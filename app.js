{
const $=id=>document.getElementById(id);
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c]);
const LANG=navigator.language||'en';
const VIEWS={list:'Invoices',add:'New invoice',projects:'Project folders',stats:'Statistics',backup:'Settings & export'};
const CURS=['SEK','EUR','USD','NOK','DKK','GBP','PLN','CHF','CZK','HUF','ISK'];
const S={inv:new Map(),prj:new Map(),settings:{},loaded:false,editId:null,pending:[],keep:[],removed:[],formOpen:false,statMonth:0,busy:false,mode:null,pending_n:0,lastBackup:null};

/* ---------- helpers ---------- */
function guessCur(){const l=LANG.toLowerCase();if(l.startsWith('sv'))return'SEK';if(/^(nb|nn|no)\b/.test(l))return'NOK';if(l.startsWith('da'))return'DKK';if(l==='en-gb')return'GBP';if(l==='en-us')return'USD';if(l.startsWith('pl'))return'PLN';if(l.startsWith('cs'))return'CZK';if(l.startsWith('hu'))return'HUF';if(l==='de-ch'||l==='fr-ch')return'CHF';return'EUR'}
function guessVat(){return({SEK:'25, 12, 6',NOK:'25, 15, 12',DKK:'25',GBP:'20, 5',USD:'',PLN:'23, 8, 5',CZK:'21, 12',HUF:'27, 18, 5',CHF:'8.1, 2.6'})[guessCur()]??'20, 10, 5'}
const cur=()=>S.settings.currency||guessCur();
const vatRates=()=>String(S.settings.vat??guessVat()).split(/[;\s]+|,\s+/).map(s=>num(s)).filter(n=>n>0&&n<100);
const fmts={};
function money(n,c){c=c||cur();try{return(fmts[c]||(fmts[c]=new Intl.NumberFormat(LANG,{style:'currency',currency:c}))).format(n||0)}catch(e){return(n||0).toFixed(2)+' '+c}}
const pad=n=>String(n).padStart(2,'0');
function today(){const d=new Date();return d.getFullYear()+'-'+pad(d.getMonth()+1)+'-'+pad(d.getDate())}
const ym=s=>String(s||'').slice(0,7);
function monthTxt(key,long){const[y,m]=key.split('-').map(Number);return new Intl.DateTimeFormat(LANG,long?{month:'long',year:'numeric'}:{month:'short'}).format(new Date(y,m-1,1))}
function dateTxt(s){if(!s)return'';const[y,m,d]=s.split('-').map(Number);return new Intl.DateTimeFormat(LANG,{day:'numeric',month:'short',year:'numeric'}).format(new Date(y,m-1,d))}
function num(s){s=String(s??'').trim().replace(/[\s\u00a0']/g,'');if(!s)return NaN;const c=s.lastIndexOf(','),p=s.lastIndexOf('.');s=c>p?s.replace(/\./g,'').replace(',','.'):s.replace(/,/g,'');return Number(s)}
const r2=n=>Math.round((n||0)*100)/100;
function decStr(n){const sep=(1.5).toLocaleString(LANG).includes(',')?',':'.';return r2(n).toFixed(2).replace('.',sep)}
function sumByCur(list){const m=new Map();for(const i of list)m.set(i.currency||cur(),(m.get(i.currency||cur())||0)+(i.amount||0));return m}
function sumTxt(list){const m=sumByCur(list);if(!m.size)return money(0);return[...m].sort((a,b)=>a[0]===cur()?-1:b[0]===cur()?1:b[1]-a[1]).map(([c,v])=>money(v,c)).join(' + ')}
const projName=id=>S.prj.get(id)?.name||'No project';
function sortedInv(){return[...S.inv].map(([id,d])=>({id,...d})).sort((a,b)=>(b.date||'').localeCompare(a.date||'')||(b.created||'').localeCompare(a.created||''))}
function sortedPrj(){return[...S.prj].map(([id,d])=>({id,...d})).sort((a,b)=>(a.name||'').localeCompare(b.name||'',LANG))}
const safe=s=>String(s||'').normalize('NFKC').replace(/[\\/:*?"<>|#%&{}$!'`@+=^~\[\]]/g,'').replace(/\s+/g,' ').trim().slice(0,60)||'x';
function extOf(f){const t=f.type||'';if(t.includes('pdf'))return'pdf';if(t.includes('png'))return'png';if(t.includes('webp'))return'webp';if(t.includes('gif'))return'gif';if(t.includes('jpeg')||t.includes('jpg'))return'jpg';const m=/\.([a-z0-9]{2,5})$/i.exec(f.name||'');return m?m[1].toLowerCase():'bin'}
function setSync(t,warn){const e=$('sync');e.textContent=t;e.style.color=warn?'#7a1530':''}
function msg(id,t,kind){const e=$(id);e.textContent=t||'';e.className='msg'+(kind?' '+kind:'')}
function opts(sel,list,keep){const html=list.map(([v,t])=>'<option value="'+esc(v)+'">'+esc(t)+'</option>').join('');const old=sel.value;if(sel.dataset.h!==html){sel.innerHTML=html;sel.dataset.h=html}const vals=list.map(x=>String(x[0]));sel.value=vals.includes(keep??old)?(keep??old):(vals[0]??'')}

/* ---------- local database (IndexedDB) ---------- */
const DB={db:null,
  open(){return new Promise((res,rej)=>{const r=indexedDB.open('invoice-tracker',1);
    r.onupgradeneeded=()=>{const d=r.result;for(const s of['inv','prj','kv'])if(!d.objectStoreNames.contains(s))d.createObjectStore(s,{keyPath:'id'});if(!d.objectStoreNames.contains('blob'))d.createObjectStore('blob',{keyPath:'fid'})};
    r.onsuccess=()=>{DB.db=r.result;res()};r.onerror=()=>rej(r.error||new Error('This browser can\'t open local storage.'))})},
  tx(store,mode,fn){return new Promise((res,rej)=>{const t=DB.db.transaction(store,mode),s=t.objectStore(store);let out;const r=fn(s);if(r&&'onsuccess' in r)r.onsuccess=()=>{out=r.result};t.oncomplete=()=>res(out);t.onerror=t.onabort=()=>rej(t.error||new Error('Storage error'))})},
  all(st){return DB.tx(st,'readonly',s=>s.getAll())},
  get(st,k){return DB.tx(st,'readonly',s=>s.get(k))},
  put(st,v){return DB.tx(st,'readwrite',s=>s.put(v))},
  del(st,k){return DB.tx(st,'readwrite',s=>s.delete(k))}};
async function kvGet(k,def){const r=await DB.get('kv',k);return r?r.v:def}
function kvSet(k,v){return DB.put('kv',{id:k,v})}
const uid=()=>(crypto.randomUUID?crypto.randomUUID():Date.now().toString(36)+Math.random().toString(36).slice(2)).replace(/[^A-Za-z0-9-]/g,'');
const strip=o=>Object.fromEntries(Object.entries(o).filter(([k])=>k[0]!=='_'));
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const mode=()=>S.mode;

async function loadLocal(){
  S.inv=new Map((await DB.all('inv')).filter(r=>!r._deleted).map(r=>[r.id,r]));
  S.prj=new Map((await DB.all('prj')).filter(r=>!r._deleted).map(r=>[r.id,r]));
  S.settings=await kvGet('settings',{});S.lastBackup=await kvGet('lastBackup',null);
}
async function saveInv(id,data){const prev=await DB.get('inv',id);const rec={...(prev||{}),...data,id,_dirty:true,_deleted:false};await DB.put('inv',rec);S.inv.set(id,rec);SYNC.soon();updPending().then(status);return rec}
async function trashFiles(id,files){const odIds=files.map(f=>f.odId).filter(Boolean);for(const f of files){DB.del('blob',f.fid).catch(()=>{});dropUrl(f.fid)}
  if(!odIds.length)return;const rec=await DB.get('inv',id);if(rec){rec._trash=[...(rec._trash||[]),...odIds];rec._dirty=true;await DB.put('inv',rec)}}
async function deleteInv(id){const prev=await DB.get('inv',id);if(!prev)return;S.inv.delete(id);
  for(const f of prev.files||[]){DB.del('blob',f.fid).catch(()=>{});dropUrl(f.fid)}
  if(!prev._odId&&!(prev.files||[]).some(f=>f.odId)&&!(prev._trash||[]).length)await DB.del('inv',id);
  else await DB.put('inv',{...prev,_deleted:true,_dirty:true});SYNC.soon();updPending().then(status)}
async function saveProject(id,data){const prev=await DB.get('prj',id);const rec={...(prev||{}),...data,id,updated:new Date().toISOString(),_dirty:true,_deleted:false};await DB.put('prj',rec);S.prj.set(id,rec);SYNC.soon();updPending().then(status);return rec}
async function deleteProject(id){const prev=await DB.get('prj',id);if(!prev)return;S.prj.delete(id);if(!prev._odId)await DB.del('prj',id);else await DB.put('prj',{...prev,_deleted:true,_dirty:true});SYNC.soon();updPending().then(status)}
async function saveSettings(s){S.settings=s;await kvSet('settings',s);await kvSet('settingsDirty',true);SYNC.soon()}

/* attachments: local cache first, then OneDrive */
const urls=new Map();
function dropUrl(fid){const u=urls.get(fid);if(u){URL.revokeObjectURL(u);urls.delete(fid)}}
async function putBlob(fid,blob){await DB.put('blob',{fid,blob})}
async function getBlob(f){const r=await DB.get('blob',f.fid);if(r)return r.blob;
  if(f.odId&&mode()==='onedrive'&&AUTH.account&&navigator.onLine){const b=await odDownload(f.odId);const typed=f.type&&b.type!==f.type?new Blob([b],{type:f.type}):b;try{await putBlob(f.fid,typed)}catch(e){}return typed}
  return null}
async function fileUrl(f){if(urls.has(f.fid))return urls.get(f.fid);const b=await getBlob(f);if(!b)return'';const u=URL.createObjectURL(b);urls.set(f.fid,u);return u}

/* ---------- Microsoft sign-in (MSAL) ---------- */
const SCOPES=['Files.ReadWrite','User.Read'];
const AUTH={app:null,account:null,need:false,error:'',
  clientId(){return (window.INVOICE_CONFIG&&window.INVOICE_CONFIG.clientId)||localStorage.getItem('it-client-id')||''},
  redirect(){return location.origin+location.pathname.replace(/index\.html$/,'')},
  async init(){const id=AUTH.clientId();if(!id||!window.msal)return;
    AUTH.app=new msal.PublicClientApplication({auth:{clientId:id,authority:'https://login.microsoftonline.com/consumers',redirectUri:AUTH.redirect(),navigateToLoginRequestUrl:false},cache:{cacheLocation:'localStorage'}});
    await AUTH.app.initialize();
    try{const r=await AUTH.app.handleRedirectPromise();if(r&&r.account){AUTH.account=r.account;AUTH.app.setActiveAccount(r.account);AUTH.justSignedIn=true}}
    catch(e){AUTH.error=(e&&(e.errorMessage||e.message))||String(e)}
    if(!AUTH.account){AUTH.account=AUTH.app.getActiveAccount()||AUTH.app.getAllAccounts()[0]||null;if(AUTH.account)AUTH.app.setActiveAccount(AUTH.account)}},
  async signIn(){if(!AUTH.app)await AUTH.init();if(!AUTH.app)throw new Error('Add the Application (client) ID first.');await AUTH.app.loginRedirect({scopes:SCOPES,prompt:'select_account'})},
  async reauth(){if(!AUTH.app)return;await AUTH.app.acquireTokenRedirect({scopes:SCOPES,account:AUTH.account||undefined})},
  async token(force){if(!AUTH.app||!AUTH.account)throw{code:'signin'};
    try{const r=await AUTH.app.acquireTokenSilent({scopes:SCOPES,account:AUTH.account,forceRefresh:!!force});AUTH.need=false;return r.accessToken}
    catch(e){const c=(e&&(e.errorCode||e.name))||'';if((window.msal&&msal.InteractionRequiredAuthError&&e instanceof msal.InteractionRequiredAuthError)||/interaction_required|login_required|consent_required|no_account|InteractionRequired/i.test(c)){AUTH.need=true;throw{code:'signin'}}throw e}},
  async signOut(){if(!AUTH.app)return;const a=AUTH.account;AUTH.account=null;try{await AUTH.app.clearCache({account:a})}catch(e){try{localStorage.clear()}catch(err){}}}
};

/* ---------- OneDrive (Microsoft Graph) ---------- */
const GRAPH='https://graph.microsoft.com/v1.0';
const BASE=()=>((window.INVOICE_CONFIG&&window.INVOICE_CONFIG.folder)||'Invoice tracker');
const encPath=p=>p.split('/').map(encodeURIComponent).join('/');
const odItem=rel=>'/me/drive/root:/'+encPath(BASE()+(rel?'/'+rel:''));
const odPath=rel=>odItem(rel)+':';
async function gfetch(path,opt={},tries=0){
  const t=await AUTH.token(tries>0&&opt._401);
  let r;try{r=await fetch(path.startsWith('http')?path:GRAPH+path,{...opt,headers:{...(opt.headers||{}),Authorization:'Bearer '+t}})}
  catch(e){if(tries<2){await sleep(1500*(tries+1));return gfetch(path,opt,tries+1)}throw new Error('No connection to OneDrive.')}
  if(r.status===401&&tries<1)return gfetch(path,{...opt,_401:true},tries+1);
  if((r.status===429||r.status===503||r.status===502||r.status===504)&&tries<4){const ra=+(r.headers.get('Retry-After')||0);await sleep(Math.min(30000,(ra||2**tries*1.5)*1000));return gfetch(path,opt,tries+1)}
  return r}
async function gjson(path,opt){const r=await gfetch(path,opt);if(!r.ok){const t=await r.text().catch(()=>'');let m='';try{m=JSON.parse(t).error.message}catch(e){}const err=new Error('OneDrive '+r.status+(m?': '+m:''));err.status=r.status;throw err}return r.status===204?null:r.json()}
async function gdel(path){const r=await gfetch(path,{method:'DELETE'});if(!r.ok&&r.status!==404){const e=new Error('OneDrive delete failed ('+r.status+')');e.status=r.status;throw e}}
async function odDownload(id){const r=await gfetch('/me/drive/items/'+encodeURIComponent(id)+'/content');if(!r.ok){const e=new Error('Download failed ('+r.status+')');e.status=r.status;throw e}return r.blob()}
async function putJson(rel,obj){return gjson(odPath(rel)+'/content',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify(obj)})}
async function odUpload(rel,blob,conflict='rename'){
  if(blob.size<=4*1048576)return gjson(odPath(rel)+'/content?@microsoft.graph.conflictBehavior='+conflict,{method:'PUT',headers:{'Content-Type':blob.type||'application/octet-stream'},body:blob});
  const s=await gjson(odPath(rel)+'/createUploadSession',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({item:{'@microsoft.graph.conflictBehavior':conflict}})});
  const CH=327680*10;let off=0,done=null;
  while(off<blob.size){const end=Math.min(off+CH,blob.size);let r,k=0;
    for(;;){try{r=await fetch(s.uploadUrl,{method:'PUT',headers:{'Content-Range':'bytes '+off+'-'+(end-1)+'/'+blob.size},body:blob.slice(off,end)})}catch(e){r=null}if(r&&(r.ok||r.status===202))break;if(++k>3)throw new Error('Upload stopped ('+(r?r.status:'no connection')+')');await sleep(2000*k)}
    if(r.status===200||r.status===201)done=await r.json();off=end}
  return done}
const folders=new Map();
async function ensureFolder(rel){
  if(folders.has(rel))return folders.get(rel);
  const r=await gfetch(odItem(rel));
  if(r.ok){const j=await r.json();folders.set(rel,j.id);if(!rel&&j.webUrl){S.webUrl=j.webUrl;await kvSet('webUrl',j.webUrl)}return j.id}
  if(r.status!==404){const e=new Error('OneDrive '+r.status);e.status=r.status;throw e}
  const i=rel.lastIndexOf('/'),name=rel?rel.slice(i+1):BASE(),parent=rel?(i<0?'':rel.slice(0,i)):null;
  const url=parent===null?'/me/drive/root/children':'/me/drive/items/'+(await ensureFolder(parent))+'/children';
  const c=await gfetch(url,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({name,folder:{},'@microsoft.graph.conflictBehavior':'fail'})});
  if(c.ok){const j=await c.json();folders.set(rel,j.id);if(!rel&&j.webUrl){S.webUrl=j.webUrl;await kvSet('webUrl',j.webUrl)}return j.id}
  if(c.status===409){const j=await gjson(odItem(rel));folders.set(rel,j.id);return j.id}
  const e=new Error('Could not create the OneDrive folder ('+c.status+')');e.status=c.status;throw e}
const odName=s=>safe(s).replace(/[.\s]+$/,'')||'x';
function receiptDir(i){return'Receipts/'+odName(projName(i.projectId))+'/'+(ym(i.date)||'no-date')}
function receiptName(i,f){return(i.date||'no-date')+'_'+odName(i.supplier)+'.'+extOf(f)}

/* ---------- sync ---------- */
const SYNC={running:null,timer:0,last:0,err:'',step:'',
  soon(ms=1200){if(mode()!=='onedrive')return;clearTimeout(SYNC.timer);SYNC.timer=setTimeout(()=>SYNC.run(),ms)},
  run(){if(SYNC.running)return SYNC.running;if(mode()!=='onedrive'||!AUTH.account){status();return Promise.resolve()}
    if(!navigator.onLine){status();return Promise.resolve()}
    SYNC.running=(async()=>{SYNC.err='';SYNC.step='Syncing…';status();
      try{if(!S.webUrl)await ensureFolder('');await ensureFolder('data/invoices');await ensureFolder('data/projects');await push();await pull();await push();SYNC.last=Date.now();await kvSet('lastSync',SYNC.last)}
      catch(e){SYNC.err=e&&e.code==='signin'?'signin':((e&&e.message)||String(e))}
      finally{SYNC.running=null;SYNC.step='';await updPending();status();renderAll()}})();
    return SYNC.running}};
async function updPending(){S.pending_n=(await DB.all('inv')).filter(r=>r._dirty).length+(await DB.all('prj')).filter(r=>r._dirty).length}
async function push(){
  for(const p of(await DB.all('prj')).filter(r=>r._dirty)){
    if(p._deleted){if(p._odId)await gdel('/me/drive/items/'+p._odId);await DB.del('prj',p.id);continue}
    const j=await putJson('data/projects/'+p.id+'.json',strip(p));const cur=await DB.get('prj',p.id);
    if(cur&&cur.updated===p.updated){const rec={...cur,_dirty:false,_etag:j.eTag,_odId:j.id};await DB.put('prj',rec);S.prj.set(p.id,rec)}else if(cur)await DB.put('prj',{...cur,_odId:j.id})}
  const list=(await DB.all('inv')).filter(r=>r._dirty);let n=0;
  for(const i of list){n++;SYNC.step='Saving to OneDrive '+n+' of '+list.length+'…';status();
    if(i._deleted){for(const f of i.files||[])if(f.odId)await gdel('/me/drive/items/'+f.odId);for(const t of i._trash||[])await gdel('/me/drive/items/'+t);
      if(i._odId)await gdel('/me/drive/items/'+i._odId);else await gdel(odItem('data/invoices/'+i.id+'.json'));await DB.del('inv',i.id);continue}
    const dir=receiptDir(i),files=[];
    for(const f of i.files||[]){
      if(!f.odId){const b=await DB.get('blob',f.fid);if(!b){files.push(f);continue}
        const it=await odUpload(dir+'/'+receiptName(i,f),b.blob);files.push({...f,odId:it.id,odDir:dir})}
      else if(f.odDir&&f.odDir!==dir){try{const fid=await ensureFolder(dir);await gjson('/me/drive/items/'+f.odId+'?@microsoft.graph.conflictBehavior=rename',{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({parentReference:{id:fid}})});files.push({...f,odDir:dir})}catch(e){files.push(f)}}
      else files.push(f.odDir?f:{...f,odDir:dir})}
    for(const t of i._trash||[])await gdel('/me/drive/items/'+t);
    const rec={...i,files,_trash:[]};
    const j=await putJson('data/invoices/'+i.id+'.json',strip(rec));
    const cur=await DB.get('inv',i.id);
    if(cur&&!cur._deleted&&cur.updated===i.updated&&JSON.stringify(cur._trash||[])===JSON.stringify(i._trash||[])){const done={...rec,_dirty:false,_etag:j.eTag,_odId:j.id};await DB.put('inv',done);S.inv.set(i.id,done)}
    else if(cur){const merged={...cur,_odId:j.id,files:(cur.files||[]).map(f=>files.find(x=>x.fid===f.fid&&x.odId)||f),_trash:(cur._trash||[]).filter(t=>!(i._trash||[]).includes(t))};await DB.put('inv',merged);if(!merged._deleted)S.inv.set(i.id,merged)}}
  if(await kvGet('settingsDirty',false)){await putJson('data/settings.json',S.settings);await kvSet('settingsDirty',false)}
}
async function pull(again){
  const ids={inv:await ensureFolder('data/invoices'),prj:await ensureFolder('data/projects'),data:await ensureFolder('data')};
  let url=await kvGet('delta',null)||odPath('data')+'/delta';const items=[];
  try{for(let g=0;g<500;g++){const j=await gjson(url);items.push(...(j.value||[]));
      if(j['@odata.nextLink']){url=j['@odata.nextLink'];continue}
      await applyDelta(items,ids);if(j['@odata.deltaLink'])await kvSet('delta',j['@odata.deltaLink']);break}}
  catch(e){if((e.status===410||e.status===404)&&!again){await kvSet('delta',null);return pull(true)}throw e}
}
async function applyDelta(items,ids){
  const byOd=new Map();for(const st of['inv','prj'])for(const r of await DB.all(st))if(r._odId)byOd.set(r._odId,[st,r]);
  const todo=[];
  for(const it of items){
    if(it.deleted){const hit=byOd.get(it.id);if(hit&&!hit[1]._dirty){const[st,r]=hit;await DB.del(st,r.id);(st==='inv'?S.inv:S.prj).delete(r.id);if(st==='inv')for(const f of r.files||[]){DB.del('blob',f.fid).catch(()=>{});dropUrl(f.fid)}}continue}
    if(!it.file||!/\.json$/i.test(it.name||''))continue;
    const pid=it.parentReference&&it.parentReference.id,st=pid===ids.inv?'inv':pid===ids.prj?'prj':(pid===ids.data&&it.name==='settings.json')?'set':null;
    if(st)todo.push([st,it])}
  let k=0;const work=async()=>{while(todo.length){const[st,it]=todo.shift();k++;if(k%10===0){SYNC.step='Downloading '+k+'…';status()}
      if(st==='set'){if(!(await kvGet('settingsDirty',false))){const d=JSON.parse(await(await odDownload(it.id)).text());S.settings={...S.settings,...strip(d)};await kvSet('settings',S.settings)}continue}
      const id=it.name.slice(0,-5),loc=await DB.get(st,id);if(loc&&loc._etag===it.eTag)continue;
      let d;try{d=JSON.parse(await(await odDownload(it.id)).text())}catch(e){continue}
      if(loc&&loc._dirty&&(loc.updated||'')>=(d.updated||''))continue;
      const rec={...strip(d),id,_dirty:false,_deleted:false,_etag:it.eTag,_odId:it.id};
      if(st==='inv'&&loc)for(const f of loc.files||[])if(!(rec.files||[]).some(x=>x.fid===f.fid)){DB.del('blob',f.fid).catch(()=>{});dropUrl(f.fid)}
      await DB.put(st,rec);(st==='inv'?S.inv:S.prj).set(id,rec)}};
  await Promise.all([work(),work(),work(),work()]);
}

/* ---------- saving files out (OneDrive / share / phone) ---------- */
function downloadBlob(name,blob){const a=document.createElement('a'),u=URL.createObjectURL(blob);a.href=u;a.download=name;document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(u),60000)}
async function output(name,blob,msgId,odDir){
  const file=new File([blob],name,{type:blob.type||'application/octet-stream'}),canShare=!!(navigator.canShare&&navigator.canShare({files:[file]}));
  const choices=[];if(mode()==='onedrive'&&AUTH.account&&odDir)choices.push({k:'od',label:'Save to OneDrive',pri:true});
  if(canShare)choices.push({k:'share',label:'Share or send…',pri:!choices.length});choices.push({k:'dl',label:'Save on this phone',pri:!choices.length});
  const k=await pick(name+' is ready ('+(blob.size/1048576).toFixed(1)+' MB).',choices);if(!k){msg(msgId,'');return null}
  if(k==='od'){msg(msgId,'Saving to OneDrive…');await odUpload(odDir+'/'+name,blob);msg(msgId,'Saved to OneDrive › '+BASE()+' › '+odDir+' › '+name,'ok')}
  else if(k==='share'){try{await navigator.share({files:[file],title:name})}catch(e){if(e&&e.name==='AbortError'){msg(msgId,'');return null}throw e}msg(msgId,'Shared: '+name,'ok')}
  else{downloadBlob(name,blob);msg(msgId,'Saved to Downloads: '+name,'ok')}
  return k}

/* ---------- dialogs ---------- */
function ask(text,{input=null,ok='OK',danger=false}={}){return new Promise(res=>{const d=$('dlg'),i=$('dlg-in'),okb=$('dlg-ok');$('dlg-t').textContent=text;okb.textContent=ok;okb.className='btn '+(danger?'dan':'pri');i.classList.toggle('hide',input===null);i.value=input??'';d.classList.remove('hide');(input!==null?i:okb).focus();const done=v=>{d.classList.add('hide');okb.onclick=$('dlg-no').onclick=i.onkeydown=null;res(v)};okb.onclick=()=>done(input!==null?i.value.trim():true);$('dlg-no').onclick=()=>done(input!==null?null:false);i.onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();okb.click()}}})}
function pick(text,choices){return new Promise(res=>{const d=$('pick');$('pick-t').textContent=text;$('pick-b').innerHTML=choices.map(c=>'<button type="button" class="btn'+(c.pri?' pri':'')+'" data-k="'+esc(c.k)+'">'+esc(c.label)+'</button>').join('')+'<button type="button" class="btn" data-k="">Cancel</button>';d.classList.remove('hide');$('pick-b').querySelector('button').focus();$('pick-b').onclick=e=>{const b=e.target.closest('[data-k]');if(!b)return;d.classList.add('hide');$('pick-b').onclick=null;res(b.dataset.k||null)}})}
function status(){const e=$('sync');let t='',warn=false;
  if(!S.loaded)t='Loading…';
  else if(mode()!=='onedrive')t='On this phone';
  else if(!AUTH.app)t='OneDrive not set up',warn=true;
  else if(!AUTH.account||SYNC.err==='signin'||AUTH.need)t='Sign in to OneDrive',warn=true;
  else if(SYNC.running)t=SYNC.step||'Syncing…';
  else if(!navigator.onLine)t='Offline'+(S.pending_n?' · '+S.pending_n+' waiting':''),warn=!!S.pending_n;
  else if(SYNC.err)t='Sync problem – tap',warn=true;
  else if(S.pending_n)t=S.pending_n+' waiting to sync';
  else t=SYNC.last?'Saved in OneDrive ✓':'OneDrive';
  e.textContent=t;e.classList.toggle('warn',warn);
  const si=$('signin');if(si)si.classList.toggle('hide',!(mode()==='onedrive'&&AUTH.app&&(!AUTH.account||SYNC.err==='signin'||AUTH.need)));
  if($('v-backup').classList.contains('on'))renderBackup()}
function setSync(t){if(t)$('sync').textContent=t;else status()}
function view(src){$('viewer-img').src=src;$('viewer').classList.remove('hide');$('viewer-x').focus()}
$('viewer-x').onclick=()=>{$('viewer').classList.add('hide');$('viewer-img').removeAttribute('src')};
addEventListener('keydown',e=>{if(e.key==='Escape'){if(!$('ed').classList.contains('hide'))$(ED.step===2?'ed-back':'ed-cancel').click();else if(!$('viewer').classList.contains('hide'))$('viewer-x').click();else if(!$('dlg').classList.contains('hide'))$('dlg-no').click()}});

/* ---------- routing ---------- */
function route(){let v=location.hash.slice(1);if(!VIEWS[v])v='list';document.querySelectorAll('.view').forEach(s=>s.classList.toggle('on',s.id==='v-'+v));document.querySelectorAll('nav button').forEach(b=>b.classList.toggle('on',b.dataset.go===v));$('vt').textContent=v==='add'&&S.editId?'Edit invoice':VIEWS[v];if(v==='add'&&!S.formOpen)newForm();if(v!=='add')S.formOpen=false;scrollTo(0,0)}
function go(v){if(location.hash==='#'+v)route();else location.hash=v}
addEventListener('hashchange',route);
document.addEventListener('click',e=>{const b=e.target.closest('[data-go]');if(!b)return;const v=b.dataset.go;if(v==='add'){newForm();S.formOpen=true}go(v)});

/* ---------- rendering ---------- */
function renderAll(){renderSelects();renderList();renderProjects();renderStats();renderBackup();renderHeader()}
function renderHeader(){const now=today().slice(0,7),list=sortedInv().filter(i=>ym(i.date)===now);$('sum').textContent=S.inv.size?monthTxt(now,true)+': '+sumTxt(list)+' · '+list.length+' invoice'+(list.length===1?'':'s'):''}
function renderSelects(){
  const pr=sortedPrj().map(p=>[p.id,p.name]);
  opts($('f-proj'),[['','All projects'],...pr]);
  opts($('s-proj'),[['','All projects'],...pr]);
  const months=[...new Set(sortedInv().map(i=>ym(i.date)).filter(Boolean))];
  opts($('f-month'),[['','All months'],...months.map(m=>[m,monthTxt(m,true)])]);
  const fp=$('f-project');opts(fp,[['','Choose a project…'],...pr]);
  const curs=[...new Set([cur(),...CURS,...sortedInv().map(i=>i.currency).filter(Boolean)])];
  opts($('st-cur'),curs.map(c=>[c,c]),cur());
  if(!S.formOpen||!$('f-currency').value)opts($('f-currency'),curs.map(c=>[c,c]),cur());else opts($('f-currency'),curs.map(c=>[c,c]));
  $('dl-sup').innerHTML=[...new Set(sortedInv().map(i=>i.supplier).filter(Boolean))].slice(0,300).map(s=>'<option value="'+esc(s)+'">').join('');
  $('dl-cat').innerHTML=[...new Set(sortedInv().map(i=>i.category).filter(Boolean))].map(s=>'<option value="'+esc(s)+'">').join('');
  const dlist=(id,vals)=>{$(id).innerHTML=[...new Set(vals.filter(Boolean))].slice(0,100).map(s=>'<option value="'+esc(s)+'">').join('')};
  dlist('dl-pay',['Company card','Private card','Cash','Bank transfer',...sortedInv().map(i=>i.payMethod)]);
  dlist('dl-acc',sortedInv().map(i=>i.payAccount));
  dlist('dl-cur',[...sortedInv().map(i=>i.origCurrency),'BAM','RSD','HUF','CZK','PLN','RON','BGN','CHF','GBP','USD','EUR','SEK','NOK','DKK','TRY','MKD','ALL']);
  opts($('x-proj'),[['','All project folders'],...pr]);
  const yrs=[...new Set(months.map(m=>m.slice(0,4)))];
  opts($('x-per'),[['','All dates'],...yrs.map(y=>['y:'+y,'Year '+y]),...months.map(m=>['m:'+m,monthTxt(m,true)])]);
}
function listFiltered(all){const q=$('q').value.trim().toLowerCase(),fp=$('f-proj').value,fm=$('f-month').value,fs=$('f-status').value;return all.filter(i=>(!fp||i.projectId===fp)&&(!fm||ym(i.date)===fm)&&(!fs||(fs==='paid')===!!i.paid)&&(!q||[i.supplier,i.number,i.note,i.category,i.payMethod,projName(i.projectId)].join(' ').toLowerCase().includes(q)))}
function renderList(){
  const all=sortedInv();
  const list=listFiltered(all);$('l-pdf').classList.toggle('hide',!list.length);
  const groups=new Map();for(const i of list){const k=ym(i.date)||'????';(groups.get(k)||groups.set(k,[]).get(k)).push(i)}
  $('list').innerHTML=[...groups].map(([k,items])=>'<div class="mh"><span>'+esc(k==='????'?'No date':monthTxt(k,true))+'</span><span>'+esc(sumTxt(items))+'</span></div>'+items.map(i=>'<button type="button" class="item" data-id="'+esc(i.id)+'"><b>'+esc(i.supplier||'—')+'</b><span class="amt">'+esc(money(i.amount,i.currency))+'</span><span class="sub">'+esc(dateTxt(i.date))+' · '+esc(projName(i.projectId))+(i.number?' · #'+esc(i.number):'')+'</span><span class="sub">'+(i.files?.length?i.files.length+' file'+(i.files.length>1?'s':'')+' ':'')+(i.paid?'<span class="tag ok">Paid</span>':'<span class="tag">Unpaid</span>')+'</span></button>').join('')).join('');
  const e=$('empty');
  if(!S.loaded&&!all.length){e.textContent='Loading your invoices…';e.classList.remove('hide')}
  else if(!all.length){e.innerHTML='No invoices yet. Tap <b>Add</b> below to register your first one.';e.classList.remove('hide')}
  else if(!list.length){e.textContent='No invoices match these filters.';e.classList.remove('hide')}
  else e.classList.add('hide');
  const b=$('banner'),lb=S.lastBackup,days=lb?Math.floor((Date.now()-Date.parse(lb))/864e5):null;
  if(all.length&&mode()==='local'&&(days===null||days>=30)){$('banner-t').textContent=days===null?'Saved only on this phone. Make a backup.':'Last backup was '+days+' days ago.';b.classList.remove('hide')}else b.classList.add('hide');
  $('welcome').classList.toggle('hide',!S.loaded||!!mode());
}
function renderProjects(){
  const all=sortedInv(),y=String(new Date().getFullYear());
  const ps=sortedPrj();
  const orphan=all.filter(i=>!S.prj.has(i.projectId));
  const rows=ps.map(p=>({id:p.id,name:p.name,items:all.filter(i=>i.projectId===p.id)}));
  if(orphan.length)rows.push({id:'',name:'No project',items:orphan});
  $('plist').innerHTML=rows.length?rows.map(r=>{const yr=r.items.filter(i=>(i.date||'').startsWith(y));return'<div class="pc"><div><h3>'+esc(r.name)+'</h3><span class="mut">'+r.items.length+' invoice'+(r.items.length===1?'':'s')+(r.items[0]?' · latest '+esc(dateTxt(r.items[0].date)):'')+'</span></div><div class="big">'+esc(sumTxt(r.items))+'<div class="mut" style="font-size:13px;font-weight:600">'+esc(y)+': '+esc(sumTxt(yr))+'</div></div><div class="ln"><button type="button" class="btn sm" data-open="'+esc(r.id)+'">Open folder</button><button type="button" class="btn sm" data-pstat="'+esc(r.id)+'">Statistics</button>'+(r.items.length?'<button type="button" class="btn sm" data-ppdf="'+esc(r.id)+'">Export PDF</button>':'')+(r.id?'<button type="button" class="btn sm" data-ren="'+esc(r.id)+'">Rename</button>'+(r.items.length?'':'<button type="button" class="btn sm dan" data-pdel="'+esc(r.id)+'">Delete</button>'):'')+'</div></div>'}).join(''):'<p class="empty">No project folders yet. Add one above, for example a customer, a building site or "Private".</p>';
}
function statBase(){const y=$('s-year').value,p=$('s-proj').value,c=$('s-cur').value||cur();return sortedInv().filter(i=>(i.currency||cur())===c&&(!p||i.projectId===p)&&(i.date||'').startsWith(y))}
function renderStats(){
  const all=sortedInv(),nowY=new Date().getFullYear(),nowM=new Date().getMonth()+1;
  const years=[...new Set([String(nowY),...all.map(i=>(i.date||'').slice(0,4)).filter(Boolean)])].sort().reverse();
  opts($('s-year'),years.map(y=>[y,y]));
  const curs=[...new Set([cur(),...all.map(i=>i.currency||cur())])];
  opts($('s-cur'),curs.map(c=>[c,c]));$('s-cur').classList.toggle('hide',curs.length<2);
  const y=+$('s-year').value,c=$('s-cur').value||cur(),base=statBase();
  const tot=base.reduce((s,i)=>s+(i.amount||0),0),vat=base.reduce((s,i)=>s+(i.vat||0),0),unp=base.filter(i=>!i.paid).reduce((s,i)=>s+(i.amount||0),0);
  $('k1l').textContent='Total '+y+($('s-proj').value?' · '+projName($('s-proj').value):'')+' · '+base.length+' invoice'+(base.length===1?'':'s');
  $('k1').textContent=money(tot,c);$('k2').textContent=money(vat,c);$('k3').textContent=money(unp,c);
  const ms=[];for(let m=1;m<=12;m++){const k=y+'-'+pad(m),items=base.filter(i=>ym(i.date)===k);ms.push({m,k,items,t:items.reduce((s,i)=>s+(i.amount||0),0)})}
  const max=Math.max(1,...ms.map(x=>x.t));
  if(S.statMonth&&!ms.some(x=>x.m===S.statMonth))S.statMonth=0;
  $('months').innerHTML=ms.map(x=>{const fut=y>nowY||(y===nowY&&x.m>nowM),run=y===nowY&&x.m===nowM;return'<button type="button" class="br'+(fut?' fut':'')+(run?' run':'')+(S.statMonth===x.m?' sel':'')+'" data-m="'+x.m+'"'+(fut?' disabled':'')+' aria-pressed="'+(S.statMonth===x.m)+'"><span class="lb">'+esc(monthTxt(x.k))+'</span><span class="bar"><i style="width:'+(x.t/max*100).toFixed(1)+'%"></i></span><span class="v">'+esc(fut?'—':money(x.t,c))+'</span>'+(x.items.length||run?'<span class="n">'+x.items.length+' inv.'+(run?' · running':'')+'</span>':'')+'</button>'}).join('');
  const sel=S.statMonth?ms[S.statMonth-1]:null,pb=sel?sel.items:base;
  $('ph').textContent='By project folder';
  $('pmonth').innerHTML=sel?'<button type="button" class="chip" id="clear-m">'+esc(monthTxt(sel.k,true))+(y===nowY&&sel.m===nowM?' (running)':'')+' · show whole year ×</button>':'<p class="note">Whole year '+y+'. Tap a month above for one month.</p>';
  const byP=new Map();for(const i of pb){const k=S.prj.has(i.projectId)?i.projectId:'';(byP.get(k)||byP.set(k,[]).get(k)).push(i)}
  const pr=[...byP].map(([id,items])=>({id,items,t:items.reduce((s,i)=>s+(i.amount||0),0)})).sort((a,b)=>b.t-a.t),pmax=Math.max(1,...pr.map(x=>x.t));
  $('projs').innerHTML=pr.length?pr.map(x=>'<button type="button" class="br pr" data-sp="'+esc(x.id)+'"><span class="lb">'+esc(projName(x.id))+'</span><span class="v">'+esc(money(x.t,c))+'</span><span class="bar"><i style="width:'+(x.t/pmax*100).toFixed(1)+'%"></i></span><span class="n">'+x.items.length+' inv. · VAT '+esc(money(x.items.reduce((s,i)=>s+(i.vat||0),0),c))+'</span></button>').join(''):'<p class="empty">Nothing in this period.</p>';
}
function renderBackup(){const lb=S.lastBackup;$('last').textContent=lb?'Last backup: '+dateTxt(lb.slice(0,10)):'No backup ZIP yet';
  if(document.activeElement!==$('st-vat'))$('st-vat').value=S.settings.vat??guessVat();if(document.activeElement!==$('st-person'))$('st-person').value=S.settings.person||'';
  const od=mode()==='onedrive',cid=AUTH.clientId();
  $('st-mode').textContent=od?(AUTH.account?'Saving to OneDrive':'OneDrive – not signed in'):'Saved only on this phone';
  $('st-detail').textContent=od?(AUTH.account?'Signed in as '+(AUTH.account.username||AUTH.account.name||'')+'. Folder: '+BASE()+'. '+(SYNC.last?'Last sync '+new Date(SYNC.last).toLocaleString(LANG,{dateStyle:'medium',timeStyle:'short'})+'.':'')+(S.pending_n?' '+S.pending_n+' change(s) waiting.':''):'Tap Sign in to continue saving to OneDrive.'):(cid?'Tap Connect OneDrive to save everything to your OneDrive.':'To save in OneDrive, do the one-time Microsoft setup below first.');
  $('od-connect').textContent=od&&!AUTH.account?'Sign in to OneDrive':'Connect OneDrive';
  $('od-connect').classList.toggle('hide',od&&!!AUTH.account);$('od-sync').classList.toggle('hide',!(od&&AUTH.account));$('od-stop').classList.toggle('hide',!od);
  const wu=S.webUrl;$('od-open').classList.toggle('hide',!(od&&wu));if(wu)$('od-open').href=wu;
  if(SYNC.err&&SYNC.err!=='signin'&&!$('od-msg').textContent)msg('od-msg','Last sync stopped: '+SYNC.err,'err');
  $('redir').textContent=AUTH.redirect();if(document.activeElement!==$('cid'))$('cid').value=cid;
  if(!cid&&!$('setup').open)$('setup').open=true}

/* ---------- list / projects / stats events ---------- */
['q','f-proj','f-month','f-status'].forEach(id=>$(id).addEventListener('input',renderList));
['s-year','s-proj','s-cur'].forEach(id=>$(id).addEventListener('input',()=>{S.statMonth=0;renderStats()}));
$('list').addEventListener('click',e=>{const b=e.target.closest('.item');if(b)openEdit(b.dataset.id)});
$('months').addEventListener('click',e=>{const b=e.target.closest('[data-m]');if(!b||b.disabled)return;const m=+b.dataset.m;S.statMonth=S.statMonth===m?0:m;renderStats();$('ph').scrollIntoView({block:'start',behavior:'smooth'})});
$('pmonth').addEventListener('click',e=>{if(e.target.closest('#clear-m')){S.statMonth=0;renderStats()}});
$('projs').addEventListener('click',e=>{const b=e.target.closest('[data-sp]');if(!b)return;const y=$('s-year').value;$('f-proj').value=b.dataset.sp;$('f-month').value=S.statMonth?y+'-'+pad(S.statMonth):'';$('q').value='';$('f-status').value='';renderList();go('list')});
$('plist').addEventListener('click',async e=>{
  const o=e.target.closest('[data-open]'),st=e.target.closest('[data-pstat]'),rn=e.target.closest('[data-ren]'),dl_=e.target.closest('[data-pdel]');
  if(o){$('f-proj').value=o.dataset.open;$('f-month').value='';$('q').value='';$('f-status').value='';renderList();go('list')}
  if(st){$('s-proj').value=st.dataset.pstat;S.statMonth=0;renderStats();go('stats')}
  const pp=e.target.closest('[data-ppdf]');if(pp){const id=pp.dataset.ppdf,items=sortedInv().filter(i=>id?i.projectId===id:!S.prj.has(i.projectId)).reverse(),t=pp.textContent;pp.textContent='Building PDF…';try{await exportPdf(items,pdfMeta(items,projName(id),'All dates'),'p-msg',pp)}finally{pp.textContent=t}return}
  if(rn){const p=S.prj.get(rn.dataset.ren);const name=await ask('Rename project folder',{input:p?.name||'',ok:'Rename'});if(name&&name!==p?.name){await saveProject(rn.dataset.ren,{...strip(p),name});for(const i of sortedInv().filter(x=>x.projectId===rn.dataset.ren))await saveInv(i.id,{updated:new Date().toISOString()});renderAll()}}
  if(dl_){const p=S.prj.get(dl_.dataset.pdel);if(await ask('Delete the empty folder "'+(p?.name||'')+'"?',{ok:'Delete',danger:true})){await deleteProject(dl_.dataset.pdel);renderAll()}}
});
async function createProject(name){name=name.trim();if(!name)return null;const ex=sortedPrj().find(p=>p.name.toLowerCase()===name.toLowerCase());if(ex)return ex.id;const id=uid();await saveProject(id,{name,created:new Date().toISOString()});return id}
$('p-add').onclick=async()=>{const v=$('p-new').value;if(!v.trim())return $('p-new').focus();try{await createProject(v);$('p-new').value='';renderAll()}catch(err){await ask('Could not create folder: '+(err.message||err.code))}};
$('p-new').onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();$('p-add').click()}};

/* ---------- form ---------- */
function clearPending(){S.pending.forEach(p=>URL.revokeObjectURL(p.url));S.pending=[];S.keep=[];S.removed=[]}
function newForm(){clearPending();S.editId=null;$('form').reset();$('f-date').value=today();const fp=$('f-proj').value;$('f-project').value=fp&&S.prj.has(fp)?fp:(S.lastProject&&S.prj.has(S.lastProject)?S.lastProject:'');opts($('f-currency'),[...$('f-currency').options].map(o=>[o.value,o.text]),cur());if(S.lastPay){$('f-pay').value=S.lastPay[0]||'';$('f-acc').value=S.lastPay[1]||''}$('f-del').classList.add('hide');$('np-row').classList.add('hide');msg('f-msg','');renderChips();renderAtt();S.formOpen=true;$('vt').textContent=VIEWS.add}
function openEdit(id){const d=S.inv.get(id);if(!d)return;clearPending();S.editId=id;S.formOpen=true;
  $('f-date').value=d.date||'';$('f-due').value=d.due||'';$('f-supplier').value=d.supplier||'';$('f-number').value=d.number||'';$('f-category').value=d.category||'';
  $('f-project').value=S.prj.has(d.projectId)?d.projectId:'';$('f-amount').value=d.amount!=null?decStr(d.amount):'';$('f-vat').value=d.vat?decStr(d.vat):'';
  opts($('f-currency'),[...new Set([...[...$('f-currency').options].map(o=>o.value),d.currency||cur()])].map(c=>[c,c]),d.currency||cur());
  $('f-pay').value=d.payMethod||'';$('f-acc').value=d.payAccount||'';$('f-orig').value=d.origAmount!=null&&d.origAmount!==''?decStr(d.origAmount):'';$('f-origcur').value=d.origCurrency||'';
  $('f-paid').checked=!!d.paid;$('f-note').value=d.note||'';S.keep=[...(d.files||[])];$('f-del').classList.remove('hide');msg('f-msg','');renderChips();renderAtt();
  if(location.hash==='#add')route();else location.hash='add'}
function renderChips(){$('vat-chips').innerHTML=vatRates().map(r=>'<button type="button" class="btn sm" data-r="'+r+'">'+esc(String(r).replace('.',decStr(1.5)[1]))+' % VAT</button>').join('')}
$('vat-chips').addEventListener('click',e=>{const b=e.target.closest('[data-r]');if(!b)return;const a=num($('f-amount').value);if(!(a>0)){msg('f-msg','Enter the total first, then tap a VAT rate.','err');return $('f-amount').focus()}const r=+b.dataset.r;$('f-vat').value=decStr(a-a/(1+r/100));msg('f-msg','')});
function renderAtt(){
  const k=S.keep.map((f,i)=>({kind:'keep',i,f,src:urls.get(f.fid)||''})),p=S.pending.map((f,i)=>({kind:'pend',i,f,src:f.url}));
  $('thumbs').innerHTML=[...k,...p].map(x=>{const pdf=/pdf/.test(x.f.type||'')||/\.pdf$/i.test(x.f.name||'');const fa=x.kind==='keep'?' data-fid="'+esc(x.f.fid)+'"':'';const inner=pdf?'<a'+fa+' href="'+esc(x.src||'#')+'" target="_blank" rel="noopener"><span class="pdf">PDF</span><span class="nm">'+esc(x.f.name||'document.pdf')+'</span></a>':'<button type="button" class="open"'+fa+' data-view="'+esc(x.src)+'" aria-label="View photo">'+(x.src?'<img src="'+esc(x.src)+'" alt="">':'<span class="nm">Loading…</span>')+'</button>';return'<div class="th">'+inner+(x.kind==='pend'?'<span class="new">New</span>':'')+(pdf?'':'<button type="button" class="crop" data-ed="'+x.kind+':'+x.i+'">Crop</button>')+'<button type="button" class="x" data-rm="'+x.kind+':'+x.i+'" aria-label="Remove attachment">×</button></div>'}).join('');
  for(const f of S.keep)if(!urls.has(f.fid))fileUrl(f).then(u=>{const el=$('thumbs').querySelector('[data-fid="'+CSS.escape(f.fid)+'"]');if(!el)return;if(!u){el.innerHTML='<span class="nm">Not on this phone yet</span>';return}if(el.tagName==='A')el.href=u;else{el.dataset.view=u;el.innerHTML='<img src="'+esc(u)+'" alt="">'}}).catch(()=>{const el=$('thumbs').querySelector('[data-fid="'+CSS.escape(f.fid)+'"]');if(el)el.innerHTML='<span class="nm">Can\'t load now</span>'});
}
$('thumbs').addEventListener('click',e=>{const ed=e.target.closest('[data-ed]');if(ed)return reEdit(ed.dataset.ed);const v=e.target.closest('[data-view]');if(v){if(v.dataset.view)view(v.dataset.view);return}const r=e.target.closest('[data-rm]');if(!r)return;const[kind,i]=r.dataset.rm.split(':');if(kind==='keep')S.removed.push(...S.keep.splice(+i,1));else{const[p]=S.pending.splice(+i,1);URL.revokeObjectURL(p.url)}renderAtt()});
$('viewer').addEventListener('click',e=>{if(e.target.id==='viewer')$('viewer-x').click()});
/* ---------- photo crop & straighten ---------- */
const ED={src:null,q:null,auto:null,sc:1,step:1,base:null,cache:{},filter:'enh',rot:0,res:null,drag:-1,off:[0,0],busy:false};
try{ED.filter=localStorage.getItem('inv-filter')||'enh'}catch(e){}
async function loadSrc(blob,max=3000){
  let im=null,W=0,H=0;
  try{im=await createImageBitmap(blob,{imageOrientation:'from-image'});W=im.width;H=im.height}
  catch(e){const url=URL.createObjectURL(blob);try{im=await new Promise((res,rej)=>{const i=new Image();i.onload=()=>res(i);i.onerror=rej;i.src=url});W=im.naturalWidth;H=im.naturalHeight}finally{setTimeout(()=>URL.revokeObjectURL(url),1000)}}
  if(!W||!H)throw new Error('decode');
  const s=Math.min(1,max/Math.max(W,H)),c=document.createElement('canvas');c.width=Math.max(2,Math.round(W*s));c.height=Math.max(2,Math.round(H*s));
  c.getContext('2d').drawImage(im,0,0,c.width,c.height);im.close&&im.close();return c;
}
function hullOf(P){P=P.slice().sort((a,b)=>a[0]-b[0]||a[1]-b[1]);const cr=(o,a,b)=>(a[0]-o[0])*(b[1]-o[1])-(a[1]-o[1])*(b[0]-o[0]),L=[],U=[];
  for(const p of P){while(L.length>=2&&cr(L[L.length-2],L[L.length-1],p)<=0)L.pop();L.push(p)}
  for(let i=P.length-1;i>=0;i--){const p=P[i];while(U.length>=2&&cr(U[U.length-2],U[U.length-1],p)<=0)U.pop();U.push(p)}
  U.pop();L.pop();return L.concat(U)}
/* find the paper: brightest large region (Otsu), its convex hull, then the 4-corner polygon of largest area */
function detect(c){
  const s=Math.min(1,320/Math.max(c.width,c.height)),w=Math.max(16,Math.round(c.width*s)),h=Math.max(16,Math.round(c.height*s));
  const t=document.createElement('canvas');t.width=w;t.height=h;const x=t.getContext('2d',{willReadFrequently:true});x.filter='blur(1.5px)';x.drawImage(c,0,0,w,h);
  const d=x.getImageData(0,0,w,h).data,n=w*h,g=new Uint8Array(n),hist=new Uint32Array(256);
  for(let i=0;i<n;i++){const v=(d[i*4]*77+d[i*4+1]*150+d[i*4+2]*29)>>8;g[i]=v;hist[v]++}
  let sum=0;for(let i=0;i<256;i++)sum+=i*hist[i];
  let sB=0,wB=0,best=-1,thr=128;
  for(let i=0;i<256;i++){wB+=hist[i];if(!wB)continue;const wF=n-wB;if(!wF)break;sB+=i*hist[i];const mB=sB/wB,mF=(sum-sB)/wF,v=wB*wF*(mB-mF)*(mB-mF);if(v>best){best=v;thr=i}}
  const lab=new Int32Array(n).fill(-1),st=new Int32Array(n);let bestN=0,bestId=-1,id=0;
  for(let i=0;i<n;i++){if(g[i]<=thr||lab[i]>=0)continue;let sp=0,cnt=0;st[sp++]=i;lab[i]=id;
    while(sp){const p=st[--sp];cnt++;const px=p%w;
      if(px>0&&lab[p-1]<0&&g[p-1]>thr){lab[p-1]=id;st[sp++]=p-1}
      if(px<w-1&&lab[p+1]<0&&g[p+1]>thr){lab[p+1]=id;st[sp++]=p+1}
      if(p>=w&&lab[p-w]<0&&g[p-w]>thr){lab[p-w]=id;st[sp++]=p-w}
      if(p<n-w&&lab[p+w]<0&&g[p+w]>thr){lab[p+w]=id;st[sp++]=p+w}}
    if(cnt>bestN){bestN=cnt;bestId=id}id++}
  if(bestN<n*.05||bestN>n*.96)return null;
  const pts=[];for(let y=0;y<h;y++){let l=-1,r=-1;for(let xx=0;xx<w;xx++)if(lab[y*w+xx]===bestId){if(l<0)l=xx;r=xx}if(l>=0)pts.push([l,y],[l,y+1],[r+1,y],[r+1,y+1])}
  const H2=hullOf(pts);if(H2.length<4)return null;
  const arg=(f,mx)=>{let bi=0,bv=f(H2[0]);H2.forEach((p,i)=>{const v=f(p);if(mx?v>bv:v<bv){bv=v;bi=i}});return bi};
  const idx=[arg(p=>p[0]+p[1]),arg(p=>p[0]-p[1],1),arg(p=>p[0]+p[1],1),arg(p=>p[0]-p[1])];
  const area=ix=>{let a=0;for(let i=0;i<4;i++){const p=H2[ix[i]],q=H2[ix[(i+1)%4]];a+=p[0]*q[1]-q[0]*p[1]}return Math.abs(a)/2};
  for(let it=0;it<5;it++){let ch=false;for(let k=0;k<4;k++){let ba=area(idx),bj=idx[k];for(let j=0;j<H2.length;j++){const t2=idx.slice();t2[k]=j;const a=area(t2);if(a>ba+1e-6){ba=a;bj=j}}if(bj!==idx[k]){idx[k]=bj;ch=true}}if(!ch)break}
  let quad=idx.map(i=>H2[i]);const cx=quad.reduce((a,p)=>a+p[0],0)/4,cy=quad.reduce((a,p)=>a+p[1],0)/4;
  quad.sort((a,b)=>Math.atan2(a[1]-cy,a[0]-cx)-Math.atan2(b[1]-cy,b[0]-cx));
  const f=quad.reduce((bi,p,i)=>p[0]+p[1]<quad[bi][0]+quad[bi][1]?i:bi,0);quad=quad.slice(f).concat(quad.slice(0,f));
  if(area([0,1,2,3].map(i=>H2.indexOf(quad[i])))<n*.04)return null;
  return quad.map(([px,py])=>[Math.min(c.width,px*c.width/w),Math.min(c.height,py*c.height/h)]);
}
function solveH(src,dst){const A=[],b=[];
  for(let i=0;i<4;i++){const[x,y]=dst[i],[u,v]=src[i];A.push([x,y,1,0,0,0,-u*x,-u*y]);b.push(u);A.push([0,0,0,x,y,1,-v*x,-v*y]);b.push(v)}
  for(let c=0;c<8;c++){let p=c;for(let r=c+1;r<8;r++)if(Math.abs(A[r][c])>Math.abs(A[p][c]))p=r;[A[c],A[p]]=[A[p],A[c]];[b[c],b[p]]=[b[p],b[c]];
    const dv=A[c][c];if(Math.abs(dv)<1e-12)throw new Error('degenerate');
    for(let r=0;r<8;r++){if(r===c)continue;const f=A[r][c]/dv;if(!f)continue;for(let k=c;k<8;k++)A[r][k]-=f*A[c][k];b[r]-=f*b[c]}}
  return b.map((v,i)=>v/A[i][i])}
function warp(c,q){
  const dist=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1]);let W=Math.max(dist(q[0],q[1]),dist(q[3],q[2])),H=Math.max(dist(q[0],q[3]),dist(q[1],q[2]));
  const s=Math.min(1,2400/Math.max(W,H));W=Math.max(8,Math.round(W*s));H=Math.max(8,Math.round(H*s));
  const h=solveH(q,[[0,0],[W,0],[W,H],[0,H]]),sw=c.width,sh=c.height,sd=c.getContext('2d').getImageData(0,0,sw,sh).data,out=new ImageData(W,H),o=out.data;
  for(let y=0;y<H;y++){const Y=y+.5;for(let x=0;x<W;x++){const X=x+.5,den=h[6]*X+h[7]*Y+1;let u=(h[0]*X+h[1]*Y+h[2])/den-.5,v=(h[3]*X+h[4]*Y+h[5])/den-.5;
    let x0=Math.floor(u),y0=Math.floor(v),fx=u-x0,fy=v-y0;
    if(x0<0){x0=0;fx=0}else if(x0>sw-2){x0=sw-2;fx=1}if(y0<0){y0=0;fy=0}else if(y0>sh-2){y0=sh-2;fy=1}
    const i00=(y0*sw+x0)*4,i10=i00+4,i01=i00+sw*4,i11=i01+4,oi=(y*W+x)*4;
    for(let k=0;k<3;k++){const a=sd[i00+k]+(sd[i10+k]-sd[i00+k])*fx,b2=sd[i01+k]+(sd[i11+k]-sd[i01+k])*fx;o[oi+k]=a+(b2-a)*fy}o[oi+3]=255}}
  return out}
function applyFilter(base,f){
  const W=base.width,H=base.height,src=base.data,out=new ImageData(W,H),o=out.data,n=W*H;
  if(f==='orig'){o.set(src);return out}
  const g=new Uint8Array(n),hist=new Uint32Array(256);for(let i=0;i<n;i++){const v=(src[i*4]*77+src[i*4+1]*150+src[i*4+2]*29)>>8;g[i]=v;hist[v]++}
  if(f==='enh'){let lo=0,hi=255,acc=0;for(;lo<254;lo++){acc+=hist[lo];if(acc>n*.01)break}acc=0;for(;hi>1;hi--){acc+=hist[hi];if(acc>n*.03)break}if(hi-lo<40){lo=0;hi=255}
    const k=255/(hi-lo);for(let i=0;i<n*4;i+=4){o[i]=(src[i]-lo)*k;o[i+1]=(src[i+1]-lo)*k;o[i+2]=(src[i+2]-lo)*k;o[i+3]=255}return out}
  const I=new Uint32Array((W+1)*(H+1));for(let y=0;y<H;y++){let row=0;for(let x=0;x<W;x++){row+=g[y*W+x];I[(y+1)*(W+1)+x+1]=I[y*(W+1)+x+1]+row}}
  const r=Math.max(8,Math.round(Math.min(W,H)/16)),T=.86;
  for(let y=0;y<H;y++){const y1=Math.max(0,y-r),y2=Math.min(H,y+r+1);for(let x=0;x<W;x++){const x1=Math.max(0,x-r),x2=Math.min(W,x+r+1),cnt=(x2-x1)*(y2-y1),
    m=(I[y2*(W+1)+x2]-I[y1*(W+1)+x2]-I[y2*(W+1)+x1]+I[y1*(W+1)+x1])/cnt,v=g[y*W+x],val=v<m*T?v*.45:255,oi=(y*W+x)*4;o[oi]=o[oi+1]=o[oi+2]=val;o[oi+3]=255}}
  return out}
const fullQ=c=>[[0,0],[c.width,0],[c.width,c.height],[0,c.height]];
function edTitle(t){$('ed-title').textContent=t}
function cropEditor(blob){return new Promise(async res=>{
  if(ED.res)ED.res(null);ED.res=res;$('ed').classList.remove('hide');document.body.style.overflow='hidden';setStep(1,true);edTitle('Loading photo…');
  $('ed-cv').width=1;$('ed-svg').innerHTML='';
  let c=null;try{c=await loadSrc(blob)}catch(e){}
  if(!c){closeEd(false);return}
  ED.src=c;try{ED.auto=detect(c)}catch(e){ED.auto=null}
  ED.q=(ED.auto||fullQ(c)).map(p=>p.slice());ED.rot=0;ED.cache={};ED.base=null;
  edTitle(ED.auto?'Check the green corners, then tap Next':'Drag the 4 corners onto the edges of the receipt');
  requestAnimationFrame(layout);
})}
function closeEd(v){$('ed').classList.add('hide');document.body.style.overflow='';$('ed-loupe').classList.add('hide');ED.src=null;ED.base=null;ED.cache={};const r=ED.res;ED.res=null;r&&r(v)}
function setStep(n,quiet){ED.step=n;
  [['ed-wrap',1],['ed-bar1',1],['ed-next',1],['ed-cancel',1],['ed-out',2],['ed-bar2',2],['ed-use',2],['ed-back',2]].forEach(([id,k])=>$(id).classList.toggle('hide',k!==n));
  if(quiet)return;if(n===1){edTitle('Check the green corners, then tap Next');layout()}else edTitle('Pick a look and rotate if needed')}
function layout(){if(!ED.src||ED.step!==1)return;const st=$('ed-stage'),cv=$('ed-cv'),W=ED.src.width,H=ED.src.height;
  const sc=Math.min((st.clientWidth-40)/W,(st.clientHeight-40)/H);ED.sc=sc;const dw=Math.max(1,Math.round(W*sc)),dh=Math.max(1,Math.round(H*sc)),dpr=Math.min(2,window.devicePixelRatio||1);
  cv.width=Math.round(dw*dpr);cv.height=Math.round(dh*dpr);cv.style.width=dw+'px';cv.style.height=dh+'px';cv.getContext('2d').drawImage(ED.src,0,0,cv.width,cv.height);
  const sv=$('ed-svg');sv.setAttribute('width',dw);sv.setAttribute('height',dh);sv.setAttribute('viewBox','0 0 '+dw+' '+dh);drawQ()}
function drawQ(){const s=ED.sc,p=ED.q.map(([x,y])=>[+(x*s).toFixed(1),+(y*s).toFixed(1)]),W=(ED.src.width*s).toFixed(1),H=(ED.src.height*s).toFixed(1);
  $('ed-svg').innerHTML='<path d="M0 0H'+W+'V'+H+'H0Z M'+p.map(a=>a.join(' ')).join(' L')+' Z" fill="#000" fill-opacity=".5" fill-rule="evenodd"/><polygon points="'+p.map(a=>a.join(',')).join(' ')+'" fill="none" stroke="#00d488" stroke-width="2.5"/>'+p.map((a,i)=>'<circle cx="'+a[0]+'" cy="'+a[1]+'" r="'+(ED.drag===i?18:14)+'" fill="#00a86b" fill-opacity=".45" stroke="#fff" stroke-width="3"/>').join('')}
function loupe(i){const L=$('ed-loupe'),g=L.getContext('2d'),[x,y]=ED.q[i],R=240/(ED.sc*3*2);
  g.fillStyle='#000';g.fillRect(0,0,240,240);g.drawImage(ED.src,x-R/2,y-R/2,R,R,0,0,240,240);
  g.strokeStyle='#00d488';g.lineWidth=3;g.beginPath();g.moveTo(120,90);g.lineTo(120,150);g.moveTo(90,120);g.lineTo(150,120);g.stroke();
  const left=x*ED.sc<ED.src.width*ED.sc/2;L.style.left=left?'':'12px';L.style.right=left?'12px':'';L.classList.remove('hide')}
{const sv=$('ed-svg');
  sv.addEventListener('pointerdown',e=>{if(!ED.src)return;const r=sv.getBoundingClientRect(),x=e.clientX-r.left,y=e.clientY-r.top;let bi=-1,bd=56*56;
    ED.q.forEach(([qx,qy],i)=>{const d=(qx*ED.sc-x)**2+(qy*ED.sc-y)**2;if(d<bd){bd=d;bi=i}});if(bi<0)return;
    ED.drag=bi;ED.off=[ED.q[bi][0]*ED.sc-x,ED.q[bi][1]*ED.sc-y];try{sv.setPointerCapture(e.pointerId)}catch(err){}e.preventDefault();drawQ();loupe(bi)});
  sv.addEventListener('pointermove',e=>{if(ED.drag<0||!ED.src)return;const r=sv.getBoundingClientRect();
    const x=Math.max(0,Math.min(ED.src.width,(e.clientX-r.left+ED.off[0])/ED.sc)),y=Math.max(0,Math.min(ED.src.height,(e.clientY-r.top+ED.off[1])/ED.sc));
    ED.q[ED.drag]=[x,y];drawQ();loupe(ED.drag)});
  const end=()=>{if(ED.drag<0)return;ED.drag=-1;$('ed-loupe').classList.add('hide');drawQ()};sv.addEventListener('pointerup',end);sv.addEventListener('pointercancel',end)}
function renderOut(){const f=ED.filter;let fc=ED.cache[f];
  if(!fc){const img=applyFilter(ED.base,f);fc=document.createElement('canvas');fc.width=img.width;fc.height=img.height;fc.getContext('2d').putImageData(img,0,0);ED.cache[f]=fc}
  const r=((ED.rot%360)+360)%360,sw=r%180?fc.height:fc.width,sh=r%180?fc.width:fc.height,out=$('ed-out');out.width=sw;out.height=sh;
  const g=out.getContext('2d');g.save();g.translate(sw/2,sh/2);g.rotate(r*Math.PI/180);g.drawImage(fc,-fc.width/2,-fc.height/2);g.restore();
  document.querySelectorAll('#ed-bar2 [data-f]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.f===f)))}
$('ed-next').onclick=async()=>{if(ED.busy||!ED.src)return;ED.busy=true;edTitle('Straightening…');await new Promise(r=>setTimeout(r,40));
  try{ED.base=warp(ED.src,ED.q);ED.cache={};ED.rot=0;setStep(2);renderOut()}catch(e){edTitle('These corners don\'t make a shape. Move them and try again.')}finally{ED.busy=false}};
$('ed-back').onclick=()=>setStep(1);
$('ed-cancel').onclick=()=>closeEd(null);
$('ed-auto').onclick=()=>{if(!ED.src)return;if(ED.auto){ED.q=ED.auto.map(p=>p.slice());drawQ();edTitle('Edges found. Check the corners, then tap Next')}else edTitle('No clear edges found. Drag the corners yourself.')};
$('ed-full').onclick=()=>{if(!ED.src)return;ED.q=fullQ(ED.src);drawQ()};
$('ed-rl').onclick=()=>{ED.rot-=90;renderOut()};$('ed-rr').onclick=()=>{ED.rot+=90;renderOut()};
$('ed-bar2').addEventListener('click',e=>{const b=e.target.closest('[data-f]');if(!b||!ED.base)return;ED.filter=b.dataset.f;try{localStorage.setItem('inv-filter',ED.filter)}catch(err){}renderOut()});
$('ed-use').onclick=async()=>{if(ED.busy)return;ED.busy=true;edTitle('Saving photo…');try{const b=await new Promise(r=>$('ed-out').toBlob(r,'image/jpeg',.85));if(b)closeEd(b);else edTitle('Could not save this photo.')}finally{ED.busy=false}};
addEventListener('resize',()=>{if(!$('ed').classList.contains('hide'))layout()});
async function addFiles(files){
  for(const f of files){
    const name=f.name||'photo.jpg',isPdf=f.type==='application/pdf'||/\.pdf$/i.test(name);
    if(isPdf){const blob=f.type==='application/pdf'?f:new Blob([f],{type:'application/pdf'});if(blob.size>32*1048576){msg('f-msg','"'+name+'" is over 32 MB and can\'t be attached.','err');continue}S.pending.push({blob,name,type:'application/pdf',url:URL.createObjectURL(blob)});renderAtt();continue}
    if(!/^image\//.test(f.type)&&!/\.(jpe?g|png|webp|gif|heic|heif)$/i.test(name)){msg('f-msg','"'+name+'" is not a photo or PDF, so it was skipped.','err');continue}
    const out=await cropEditor(f);
    if(out===null)continue;
    const blob=out||f;
    if(!out)msg('f-msg','"'+name+'" can\'t be edited in this browser, so it was attached as it is.','err');
    if(blob.size>32*1048576){msg('f-msg','"'+name+'" is over 32 MB and can\'t be attached.','err');continue}
    S.pending.push({blob,name:out?name.replace(/\.[^.]+$/,'')+'.jpg':name,type:blob.type||f.type,url:URL.createObjectURL(blob),orig:out?f:null});renderAtt();
  }
}
async function reEdit(key){const[kind,i]=key.split(':');
  if(kind==='pend'){const p=S.pending[+i];if(!p)return;const src=p.orig||p.blob,out=await cropEditor(src);if(!out)return;URL.revokeObjectURL(p.url);Object.assign(p,{blob:out,type:out.type,url:URL.createObjectURL(out),orig:src,name:p.name.replace(/\.[^.]+$/,'')+'.jpg'})}
  else{const f=S.keep[+i];if(!f)return;msg('f-msg','Loading photo…');let src;try{src=await getBlob(f);if(!src)throw 0}catch(e){msg('f-msg','Could not load the photo. Connect to the internet and try again.','err');return}msg('f-msg','');
    const out=await cropEditor(src);if(!out)return;const at=S.keep.indexOf(f);if(at>=0)S.removed.push(...S.keep.splice(at,1));S.pending.push({blob:out,name:(f.name||'photo').replace(/\.[^.]+$/,'')+'.jpg',type:out.type,url:URL.createObjectURL(out),orig:src})}
  renderAtt()}
['in-cam','in-file'].forEach(id=>$(id).addEventListener('change',async e=>{const fs=[...e.target.files];e.target.value='';await addFiles(fs)}));
$('np-btn').onclick=()=>{const r=$('np-row'),open=r.classList.toggle('hide');$('np-btn').setAttribute('aria-expanded',String(!open));if(!open)$('f-newproj').focus()};
$('np-add').onclick=async()=>{const v=$('f-newproj').value;if(!v.trim())return $('f-newproj').focus();try{const id=await createProject(v);renderSelects();$('f-project').value=id;$('f-newproj').value='';$('np-row').classList.add('hide');$('np-btn').setAttribute('aria-expanded','false')}catch(err){msg('f-msg','Could not create folder: '+(err.message||err.code),'err')}};
$('f-newproj').onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();$('np-add').click()}};
$('f-cancel').onclick=()=>{clearPending();S.editId=null;S.formOpen=false;go('list')};
$('form').addEventListener('submit',async e=>{
  e.preventDefault();if(S.busy)return;
  const date=$('f-date').value,supplier=$('f-supplier').value.trim(),projectId=$('f-project').value,amount=num($('f-amount').value),vatIn=$('f-vat').value.trim(),vat=vatIn?num(vatIn):0,origIn=$('f-orig').value.trim(),orig=origIn?num(origIn):null;
  const bad=!date?['f-date','Add the invoice date.']:!supplier?['f-supplier','Add the supplier.']:!projectId?['f-project','Choose a project folder, or tap + New.']:!(isFinite(amount)&&$('f-amount').value.trim())?['f-amount','Enter the total amount, for example 1250,50.']:!isFinite(vat)?['f-vat','The VAT amount isn\'t a number.']:Math.abs(vat)>Math.abs(amount)?['f-vat','VAT can\'t be more than the total.']:origIn&&!isFinite(orig)?['f-orig','The original amount isn\'t a number.']:null;
  if(bad){msg('f-msg',bad[1],'err');return $(bad[0]).focus()}
  S.busy=true;$('f-save').disabled=true;
  try{
    msg('f-msg','Saving…');
    const id=S.editId||uid(),prev=S.editId?S.inv.get(S.editId):null,now=new Date().toISOString(),files=[...S.keep];
    for(const p of S.pending){const fid=uid();await putBlob(fid,p.blob);files.push({fid,name:p.name,type:p.blob.type||p.type,size:p.blob.size})}
    const data={date,due:$('f-due').value||'',supplier,number:$('f-number').value.trim(),category:$('f-category').value.trim(),projectId,amount:r2(amount),vat:r2(vat),currency:$('f-currency').value||cur(),paid:$('f-paid').checked,payMethod:$('f-pay').value.trim(),payAccount:$('f-acc').value.trim(),origAmount:orig==null?null:r2(orig),origCurrency:$('f-origcur').value.trim().toUpperCase(),note:$('f-note').value.trim(),files,created:prev?.created||now,updated:now};
    await saveInv(id,data);
    if(S.removed.length)await trashFiles(id,S.removed);
    S.lastProject=projectId;S.lastPay=[data.payMethod,data.payAccount];clearPending();S.editId=null;S.formOpen=false;
    $('f-month').value='';$('f-proj').value='';$('q').value='';$('f-status').value='';
    await updPending();renderAll();go('list');status();
  }catch(err){msg('f-msg','Not saved: '+(/quota/i.test((err&&err.name)||'')?'the phone storage is full. ':'')+((err&&err.message)||err),'err')}
  finally{S.busy=false;$('f-save').disabled=false}
});
$('f-del').onclick=async()=>{const d=S.inv.get(S.editId);if(!d)return;if(!await ask('Delete this invoice from '+(d.supplier||'')+' and its '+((d.files||[]).length)+' attachment(s)?'+(mode()==='onedrive'?' Its files go to the OneDrive recycle bin.':' This can\'t be undone.'),{ok:'Delete',danger:true}))return;
  try{await deleteInv(S.editId);clearPending();S.editId=null;S.formOpen=false;await updPending();renderAll();go('list')}catch(err){msg('f-msg','Could not delete: '+((err&&err.message)||err),'err')}};

/* ---------- backup ---------- */
function csvText(list){
  const sep=decStr(1.5).includes(',')?';':',',q=v=>{v=String(v??'');return(v.includes(sep)||/["\n\r]/.test(v))?'"'+v.replace(/"/g,'""')+'"':v};
  const head=['Date','Due date','Description','Invoice no','Project','Category','Total incl VAT','VAT','Net','Currency','Paid','Payment method','Payment account','Original amount','Original currency','Note','Attachments'];
  const rows=(list||sortedInv().reverse()).map(i=>[i.date,i.due,i.supplier,i.number,projName(i.projectId),i.category,decStr(i.amount),decStr(i.vat),decStr((i.amount||0)-(i.vat||0)),i.currency||cur(),i.paid?'Yes':'No',i.payMethod,i.payAccount,i.origAmount!=null&&i.origAmount!==''?decStr(i.origAmount):'',i.origCurrency,i.note,(i.files||[]).map(f=>f.path||f.name).join(' | ')]);
  return'\ufeff'+[head,...rows].map(r=>r.map(q).join(sep)).join('\r\n');
}
async function needZip(){if(!window.JSZip)await loadScript(['jszip.min.js'])}
$('b-csv').onclick=async()=>{try{await output('invoices-'+today()+'.csv',new Blob([csvText()],{type:'text/csv'}),'b-msg','Exports')}catch(err){msg('b-msg','Could not save: '+((err&&err.message)||err),'err')}};
$('b-zip').onclick=async()=>{
  if(S.busy)return;if(!S.inv.size){msg('b-msg','There are no invoices to back up yet.','err');return}
  S.busy=true;$('b-zip').disabled=true;
  try{await needZip();
    const zip=new JSZip(),inv=sortedInv().reverse(),used=new Set(),out=[],total=inv.reduce((s,i)=>s+(i.files||[]).length,0);let n=0,missing=0;
    for(const i of inv){const files=[];
      for(const f of i.files||[]){n++;msg('b-msg','Collecting file '+n+' of '+total+'…');
        let base='attachments/'+safe(projName(i.projectId))+'/'+(ym(i.date)||'no-date')+'/'+(i.date||'')+'_'+safe(i.supplier),p,k=1;
        do{p=base+(k>1?'_'+k:'')+'.'+extOf(f);k++}while(used.has(p));used.add(p);
        try{const b=await getBlob(f);if(!b)throw 0;zip.file(p,b);files.push({...f,path:p})}catch(e){missing++;files.push({...f,path:''})}}
      out.push({...strip(i),files})}
    zip.file('backup.json',JSON.stringify({app:'invoice-tracker',version:2,exported:new Date().toISOString(),settings:{currency:cur(),vat:S.settings.vat??guessVat(),person:S.settings.person||''},projects:sortedPrj().map(strip),invoices:out},null,1),{compression:'DEFLATE'});
    zip.file('invoices.csv',csvText(out),{compression:'DEFLATE'});
    zip.file('README.txt','Invoice tracker backup '+today()+'\r\n\r\ninvoices.csv  - all invoices, opens in Excel\r\nattachments/  - photos and PDFs by project folder and month\r\nbackup.json   - used by Settings > Restore in the app\r\n');
    const blob=await zip.generateAsync({type:'blob',compression:'STORE'},m=>msg('b-msg','Packing… '+Math.round(m.percent)+' %'));msg('b-msg','');
    const k=await output('invoices-backup-'+today()+'.zip',new Blob([blob],{type:'application/zip'}),'b-msg','Backups');
    if(k){S.lastBackup=new Date().toISOString();await kvSet('lastBackup',S.lastBackup);renderAll();if(missing)msg('b-msg',$('b-msg').textContent+' '+missing+' file(s) could not be read and are missing from the ZIP.','err')}
  }catch(err){msg('b-msg','Backup stopped: '+((err&&err.message)||err),'err')}
  finally{S.busy=false;$('b-zip').disabled=false}
};
$('b-restore').addEventListener('change',async e=>{
  const file=e.target.files[0];e.target.value='';if(!file||S.busy)return;
  S.busy=true;
  try{await needZip();
    msg('r-msg','Reading backup…');const zip=await JSZip.loadAsync(file),jf=zip.file('backup.json');if(!jf)throw new Error('This ZIP is not a backup from Invoice tracker.');
    const j=JSON.parse(await jf.async('string'));if(j.app!=='invoice-tracker'||!Array.isArray(j.invoices))throw new Error('This ZIP is not a backup from Invoice tracker.');
    const okId=s=>typeof s==='string'&&/^[A-Za-z0-9_-]{1,100}$/.test(s);
    const newInv=j.invoices.filter(i=>!(okId(i.id)&&S.inv.has(i.id)));
    if(!await ask('Restore '+newInv.length+' invoice(s) and missing project folders from this backup? '+(j.invoices.length-newInv.length)+' already in the app will be skipped.',{ok:'Restore'})){msg('r-msg','');return}
    for(const p of j.projects||[]){if(okId(p.id)&&!S.prj.has(p.id)&&p.name)await saveProject(p.id,{name:String(p.name),created:p.created||new Date().toISOString()})}
    let k=0,lost=0;
    for(const i of newInv){k++;msg('r-msg','Restoring invoice '+k+' of '+newInv.length+'…');const files=[];
      for(const f of i.files||[]){const zf=f.path&&zip.file(f.path);if(!zf){lost++;continue}const b=new Blob([await zf.async('arraybuffer')],{type:f.type||(/\.pdf$/i.test(f.path)?'application/pdf':'image/jpeg')});const fid=uid();await putBlob(fid,b);files.push({fid,name:f.name||f.path.split('/').pop(),type:b.type,size:b.size})}
      const r=i,d={date:String(r.date||''),due:String(r.due||''),supplier:String(r.supplier||''),number:String(r.number||''),category:String(r.category||''),projectId:String(r.projectId||''),amount:r2(+r.amount||0),vat:r2(+r.vat||0),currency:String(r.currency||cur()),paid:!!r.paid,payMethod:String(r.payMethod||''),payAccount:String(r.payAccount||''),origAmount:r.origAmount!=null&&r.origAmount!==''&&isFinite(+r.origAmount)?r2(+r.origAmount):null,origCurrency:String(r.origCurrency||''),note:String(r.note||''),files,created:r.created||new Date().toISOString(),updated:new Date().toISOString()};
      await saveInv(okId(r.id)?r.id:uid(),d)}
    if(!S.settings.currency&&j.settings&&j.settings.currency)await saveSettings({...S.settings,currency:j.settings.currency,vat:S.settings.vat??j.settings.vat,person:S.settings.person||j.settings.person||''});
    await updPending();renderAll();msg('r-msg','Restored '+newInv.length+' invoice(s).'+(lost?' '+lost+' attachment(s) were missing in the ZIP.':'')+(mode()==='onedrive'?' They are now being saved to OneDrive.':''),'ok');SYNC.soon(300);
  }catch(err){msg('r-msg','Restore stopped: '+((err&&err.message)||err),'err')}
  finally{S.busy=false}
});
$('st-save').onclick=async()=>{try{await saveSettings({...S.settings,currency:$('st-cur').value,vat:$('st-vat').value.trim(),person:$('st-person').value.trim()});renderAll();renderChips();msg('st-msg','Settings saved.','ok')}catch(err){msg('st-msg','Not saved: '+((err&&err.message)||err),'err')}};

/* ---------- storage: OneDrive or phone ---------- */
async function connect(){
  if(!AUTH.clientId()){go('backup');$('setup').open=true;msg('od-msg','First do the one-time Microsoft setup below.','err');return}
  if(!navigator.onLine){msg('od-msg','Connect to the internet first.','err');return}
  await kvSet('connecting',true);
  try{await AUTH.signIn()}catch(e){await kvSet('connecting',false);msg('od-msg','Could not start the Microsoft sign-in: '+((e&&(e.errorMessage||e.message))||e),'err')}}
$('w-od').onclick=connect;
$('w-local').onclick=async()=>{S.mode='local';await kvSet('mode','local');renderAll();status()};
$('od-connect').onclick=connect;
$('signin-btn').onclick=()=>{if(AUTH.account)AUTH.reauth().catch(e=>msg('od-msg','Sign-in failed: '+((e&&e.message)||e),'err'));else connect()};
$('od-sync').onclick=async()=>{msg('od-msg','');await SYNC.run();if(SYNC.err&&SYNC.err!=='signin')msg('od-msg','Sync stopped: '+SYNC.err,'err');else if(!SYNC.err)msg('od-msg','Everything is saved in OneDrive.','ok')};
$('od-stop').onclick=async()=>{if(!await ask('Stop saving to OneDrive on this phone? Everything already in OneDrive stays there. New invoices will only be saved on this phone.',{ok:'Stop',danger:true}))return;
  S.mode='local';await kvSet('mode','local');await kvSet('delta',null);folders.clear();await AUTH.signOut();renderAll();status()};
$('cid-save').onclick=async()=>{const v=$('cid').value.trim();
  if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v)){msg('od-msg','That isn\'t an Application (client) ID. It looks like 1a2b3c4d-5e6f-7a8b-9c0d-1e2f3a4b5c6d.','err');return}
  localStorage.setItem('it-client-id',v);AUTH.app=null;try{await AUTH.init()}catch(e){}msg('od-msg','ID saved. Now tap Connect OneDrive.','ok');$('setup').open=false;renderBackup()};
$('redir-copy').onclick=async()=>{try{await navigator.clipboard.writeText(AUTH.redirect());msg('od-msg','Address copied.','ok')}catch(e){msg('od-msg','Press and hold the address to copy it.','err')}};
let installEv=null;
addEventListener('beforeinstallprompt',e=>{e.preventDefault();installEv=e;$('install').classList.remove('hide')});
$('install').onclick=async()=>{if(!installEv)return;installEv.prompt();try{await installEv.userChoice}catch(e){}installEv=null;$('install').classList.add('hide')};

/* ---------- PDF report (Doxis-style) ---------- */
function loadScript(urls){return new Promise((res,rej)=>{let i=0;const next=()=>{if(i>=urls.length)return rej(new Error('the PDF tool didn\'t load. Check your connection and try again.'));const sc=document.createElement('script');sc.src=urls[i++];sc.onload=()=>res();sc.onerror=()=>{sc.remove();next()};document.head.appendChild(sc)};next()})}
async function pdfTools(){if(!window.PDFLib)await loadScript(['pdf-lib.min.js']);if(!window.fontkit)try{await loadScript(['fontkit.umd.min.js'])}catch(e){}}
function pdfDate(s){if(!s)return'';const[y,m,d]=s.split('-').map(Number);return new Intl.DateTimeFormat(LANG,{day:'2-digit',month:'2-digit',year:'numeric'}).format(new Date(y,m-1,d))}
async function buildPdf(items,meta,prog){
  await pdfTools();const{PDFDocument,StandardFonts,rgb}=window.PDFLib;
  const doc=await PDFDocument.create();doc.setTitle(meta.title);doc.setCreator('Invoice tracker');doc.setProducer('Invoice tracker');
  let F,FB,clean;
  try{if(!window.fontkit)throw 0;doc.registerFontkit(window.fontkit);
    const[a,b]=await Promise.all(['sans-Regular.ttf','sans-Bold.ttf'].map(u=>fetch(u).then(r=>{if(!r.ok)throw 0;return r.arrayBuffer()})));
    F=await doc.embedFont(a,{subset:true});FB=await doc.embedFont(b,{subset:true});
    clean=s=>String(s??'').replace(/\s+/g,' ').trim().replace(/[^\u0020-\u024F\u0300-\u036F\u0400-\u045F\u2010-\u2027\u2030-\u205E\u20A0-\u20C0\u2100-\u2122]/g,'?')}
  catch(e){F=await doc.embedFont(StandardFonts.Helvetica);FB=await doc.embedFont(StandardFonts.HelveticaBold);
    clean=s=>String(s??'').replace(/\s+/g,' ').trim().normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/đ/g,'d').replace(/Đ/g,'D').replace(/ł/g,'l').replace(/Ł/g,'L').replace(/[^\x20-\x7E\u00A0-\u00FF\u20AC\u2026]/g,'?')}
  const PW=595.28,PH=841.89,M=40,FOOT=36,GREEN=rgb(0,.478,.302),INK=rgb(.12,.12,.12),MUT=rgb(.42,.44,.43),LINE=rgb(.8,.83,.81),RED=rgb(.62,.1,.2);
  const tw=(t,f,sz)=>f.widthOfTextAtSize(t,sz);
  const fit=(t,f,sz,w)=>{t=clean(t);if(tw(t,f,sz)<=w)return t;while(t.length&&tw(t+'…',f,sz)>w)t=t.slice(0,-1);return t+'…'};
  const wrap=(t,f,sz,w)=>{t=clean(t);if(!t)return[];const out=[];let line='';for(let wd of t.split(' ')){const cand=line?line+' '+wd:wd;if(tw(cand,f,sz)<=w){line=cand;continue}if(line)out.push(line);while(wd.length>1&&tw(wd,f,sz)>w){let k=wd.length;while(k>1&&tw(wd.slice(0,k),f,sz)>w)k--;out.push(wd.slice(0,k));wd=wd.slice(k)}line=wd}if(line)out.push(line);return out};
  const amt=(n,c)=>clean(decStr(n)+' '+c);
  const T=(pg,t,x,y,sz,f,color)=>{if(t)pg.drawText(t,{x,y,size:sz,font:f,color:color||INK})};
  /* summary */
  if(meta.summary){
    let pg=doc.addPage([PW,PH]),y=PH-M-18;
    T(pg,clean(meta.title),M,y,22,FB);y-=26;
    for(const[l,v]of meta.info){T(pg,clean(l),M,y,9,FB);T(pg,fit(v,F,9,PW-2*M-100),M+100,y,9,F);y-=13}
    y-=10;
    const byC=new Map();for(const i of items){const c=i.currency||cur(),t=byC.get(c)||{a:0,v:0,u:0,n:0};t.a+=i.amount||0;t.v+=i.vat||0;if(!i.paid)t.u+=i.amount||0;t.n++;byC.set(c,t)}
    for(const[c,t]of byC){pg.drawRectangle({x:M,y:y-36,width:PW-2*M,height:40,color:rgb(.93,.97,.95)});
      [['Total ('+t.n+')',t.a],['VAT',t.v],['Unpaid',t.u]].forEach(([l,v],k)=>{const x=M+12+k*175;T(pg,clean(l),x,y-12,8,F,MUT);T(pg,amt(v,c),x,y-28,14,FB)});y-=50}
    y-=4;
    const AR=PW-M,cols=[[M,'Date',60],[M+64,'Description',196],[M+264,'Folder',124],[M+392,'Status',46]];
    const head=()=>{cols.forEach(([x,t])=>T(pg,t,x,y,8.5,FB));T(pg,'Amount',AR-tw('Amount',FB,8.5),y,8.5,FB);y-=6;pg.drawLine({start:{x:M,y},end:{x:AR,y},thickness:1,color:INK});y-=12};
    head();
    for(const i of items){if(y<FOOT+30){pg=doc.addPage([PW,PH]);y=PH-M-18;head()}
      const vals=[pdfDate(i.date),(i.supplier||'')+(i.number?'  #'+i.number:''),projName(i.projectId),i.paid?'Paid':'Unpaid'];
      cols.forEach(([x,,w],k)=>T(pg,fit(vals[k],F,8.5,w-6),x,y,8.5,F,k===3&&!i.paid?RED:INK));
      const a=amt(i.amount,i.currency||cur());T(pg,a,AR-tw(a,F,8.5),y,8.5,F);y-=6;pg.drawLine({start:{x:M,y},end:{x:AR,y},thickness:.4,color:LINE});y-=11}
  }
  /* one page per expense */
  const drawVis=(pg,v,top)=>{const aw=PW-2*M,ah=top-(FOOT+18);
    if(v.err){T(pg,fit('Attachment could not be added: '+v.err,F,9,aw),M,top-12,9,F,MUT);return}
    const s=Math.min(aw/v.w,ah/v.h),w=v.w*s,h=v.h*s,y=top-h;
    if(v.pdf)pg.drawPage(v.p,{x:M,y,width:w,height:h});else pg.drawImage(v.img,{x:M,y,width:w,height:h});
    pg.drawRectangle({x:M,y,width:w,height:h,borderColor:LINE,borderWidth:.6})};
  let k=0;
  for(const i of items){k++;prog&&prog(k,items.length);
    let pg=doc.addPage([PW,PH]);
    const L=[['ID',i.id],['Person',meta.person],['Description',i.supplier],['Invoice no.',i.number],['Category',i.category],['Folder',projName(i.projectId)],['Date',pdfDate(i.date)]];
    if(i.note)L.push(['Note',i.note]);
    const R=[['Currency',i.currency||cur()],['Amount',decStr(i.amount)],['VAT',i.vat?decStr(i.vat):''],['Payment method',i.payMethod],['Payment account',i.payAccount],['Original amount',i.origAmount!=null&&i.origAmount!==''?decStr(i.origAmount)+' '+(i.origCurrency||''):''],['Status',(i.paid?'Paid':'Unpaid')+(i.due?', due '+pdfDate(i.due):'')]];
    const col=(rows,x,lw,vw)=>{let y=PH-M-6;for(const[l,v]of rows){const ll=wrap(l,FB,8.5,lw-6),vl=wrap(v,F,8.5,vw).slice(0,8);ll.forEach((t,j)=>T(pg,t,x,y-j*10.5,8.5,FB));vl.forEach((t,j)=>T(pg,t,x+lw,y-j*10.5,8.5,F));y-=Math.max(1,ll.length,vl.length)*10.5+2.5}return y};
    const top=Math.min(col(L,M,92,176),col(R,326,92,137))-14;
    const vis=[];
    for(const f of i.files||[]){
      try{const blob=await getBlob(f);if(!blob)throw 0;const bytes=new Uint8Array(await blob.arrayBuffer()),t=(f.type||blob.type||'').toLowerCase();
        if(t.includes('pdf')||/\.pdf$/i.test(f.name||'')){const src=await PDFDocument.load(bytes,{ignoreEncryption:true});const pages=await doc.embedPdf(src,src.getPageIndices());pages.forEach(p=>vis.push({p,w:p.width,h:p.height,pdf:true}))}
        else{let img=null;try{img=t.includes('png')?await doc.embedPng(bytes):/jpe?g/.test(t)?await doc.embedJpg(bytes):null}catch(e){img=null}
          if(!img){const c=await loadSrc(blob,2400),jb=await new Promise(res=>c.toBlob(res,'image/jpeg',.85));img=await doc.embedJpg(new Uint8Array(await jb.arrayBuffer()))}
          vis.push({img,w:img.width,h:img.height})}
      }catch(e){vis.push({err:f.name||'file'})}}
    if(!vis.length)T(pg,'No receipt attached',M,top-12,9,F,MUT);
    vis.forEach((v,j)=>{if(j){pg=doc.addPage([PW,PH]);drawVis(pg,v,PH-M)}else drawVis(pg,v,top)});
  }
  const pages=doc.getPages(),N=pages.length;
  pages.forEach((p,ix)=>{p.drawRectangle({x:0,y:0,width:PW,height:FOOT,color:GREEN});const t=clean('Exported with Invoice tracker · '+(ix+1)+' / '+N);p.drawText(t,{x:(PW-tw(t,F,9))/2,y:FOOT/2-3,size:9,font:F,color:rgb(1,1,1)})});
  return doc.save();
}
async function exportPdf(items,meta,msgId,btn){
  if(S.busy)return;if(!items.length){msg(msgId,'No invoices match this selection.','err');return}
  S.busy=true;if(btn)btn.disabled=true;
  try{msg(msgId,'Loading PDF tool…');const bytes=await buildPdf(items,meta,(k,n)=>msg(msgId,'Adding invoice '+k+' of '+n+'…'));
    const blob=new Blob([bytes],{type:'application/pdf'});msg(msgId,'');
    await output(meta.file,blob,msgId,'Reports')}
  catch(err){msg(msgId,'Could not create the PDF: '+((err&&err.message)||err),'err')}
  finally{S.busy=false;if(btn)btn.disabled=false}
}
function pdfMeta(items,folder,period){const person=S.settings.person||'';return{title:'Expense report',person,summary:true,
  info:[['Folder',folder],['Period',period],['Person',person||'—'],['Created',dateTxt(today())],['Expenses',String(items.length)]],
  file:('Expenses '+safe(folder)+' '+safe(period)).replace(/\s+/g,' ').trim()+'.pdf'}}
$('x-pdf').onclick=()=>{const p=$('x-proj').value,per=$('x-per').value,st=$('x-stat').value;
  const items=sortedInv().reverse().filter(i=>(!p||i.projectId===p)&&(!per||(per.startsWith('m:')?ym(i.date)===per.slice(2):(i.date||'').startsWith(per.slice(2))))&&(!st||(st==='paid')===!!i.paid));
  const meta=pdfMeta(items,p?projName(p):'All project folders',!per?'All dates':per.startsWith('m:')?monthTxt(per.slice(2),true):per.slice(2));meta.summary=$('x-sum').checked;
  exportPdf(items,meta,'x-msg',$('x-pdf'))};
$('l-pdf').onclick=()=>{const items=listFiltered(sortedInv()).reverse(),fp=$('f-proj').value,fm=$('f-month').value;
  exportPdf(items,pdfMeta(items,fp?projName(fp):'All project folders',fm?monthTxt(fm,true):'All dates'),'l-msg',$('l-pdf'))};

/* ---------- start ---------- */
function fatal(t){document.querySelector('main').innerHTML='<p class="empty" style="margin-top:24px">'+esc(t)+'</p>';document.querySelector('nav').classList.add('hide');$('sync').textContent=''}
async function init(){
  try{await DB.open()}catch(e){fatal('This browser can\'t keep data for the app. Open it in Chrome, not in an incognito tab.');return}
  await loadLocal();S.mode=await kvGet('mode',null);S.webUrl=await kvGet('webUrl',null);SYNC.last=await kvGet('lastSync',0);
  try{await AUTH.init()}catch(e){AUTH.error=(e&&(e.errorMessage||e.message))||String(e)}
  const wasConnecting=await kvGet('connecting',false);
  if(AUTH.justSignedIn||wasConnecting){await kvSet('connecting',false);
    if(AUTH.account){const me=AUTH.account.homeAccountId||AUTH.account.username,prev=await kvGet('account',null);
      if(prev&&prev!==me){await kvSet('delta',null);for(const st of['inv','prj'])for(const r of await DB.all(st))await DB.put(st,{...r,_dirty:true,_etag:null,_odId:null,files:r.files?r.files.map(f=>({...f,odId:undefined,odDir:undefined})):r.files})}
      await kvSet('account',me);S.mode='onedrive';await kvSet('mode','onedrive');history.replaceState(null,'',AUTH.redirect()+'#backup')}
    else if(wasConnecting)history.replaceState(null,'',AUTH.redirect()+'#backup')}
  if(location.hash.length>1&&!VIEWS[location.hash.slice(1)])history.replaceState(null,'',location.pathname);
  S.loaded=true;await updPending();route();renderAll();status();
  if(AUTH.error)msg('od-msg','Microsoft sign-in problem: '+AUTH.error,'err');
  if(mode()==='onedrive')SYNC.run();
  addEventListener('online',()=>{status();SYNC.soon(300)});addEventListener('offline',status);
  document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible'&&Date.now()-SYNC.last>60000)SYNC.soon(300)});
  if('serviceWorker' in navigator&&location.protocol==='https:')navigator.serviceWorker.register('sw.js').catch(()=>{});
  if(navigator.storage&&navigator.storage.persist)navigator.storage.persist().catch(()=>{});
}
init();
}
