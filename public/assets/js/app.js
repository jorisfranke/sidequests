const $=(s,r=document)=>r.querySelector(s);const $$=(s,r=document)=>[...r.querySelectorAll(s)];
let csrf='',currentUser=null,currentConversation=null,quests=[];
async function api(path,options={}){
  const opts={...options,headers:{'Content-Type':'application/json','X-CSRF-Token':csrf,...options.headers}};
  const res=await fetch(path,opts);const data=await res.json().catch(()=>({}));
  if(!res.ok) throw new Error(data.error||'Aktion fehlgeschlagen');
  return data;
}
function toast(msg){const el=$('#toast');el.textContent=msg;el.hidden=false;clearTimeout(el._t);el._t=setTimeout(()=>el.hidden=true,2600)}
function initials(name='') {return name.trim().split(/\s+/).slice(0,2).map(v=>v[0]||'').join('').toUpperCase()}
async function bootstrap(){
  try{({csrf}=await api('/api/csrf'));currentUser=(await api('/api/users/me')).user}catch(e){showAuth();return}
  showApp();
}
function showAuth(){ $('#auth-screen').hidden=false;$('#shell').hidden=true }
async function showApp(){ $('#auth-screen').hidden=true;$('#shell').hidden=false;await loadMe();await loadRegion();showView('region') }
async function loadMe(){
  const {user}=await api('/api/users/me');currentUser=user;
  const letter=initials(user.name);
  $('#profile-button').textContent=letter;$('#profile-avatar').textContent=letter;
  $('#profile-name').textContent=user.name;$('#profile-username').textContent='@'+user.username;
  $('#profile-streak').textContent=user.current_streak||0;$('#profile-longest').textContent='Längster: '+(user.longest_streak||0);
  $('#profile-form [name=name]').value=user.name||'';$('#profile-form [name=age]').value=user.age||'';$('#profile-form [name=timezone]').value=user.timezone||'Europe/Berlin';
  $('#open-admin').hidden=!Boolean(user.is_admin);
}
function showView(view){
  $$('.view').forEach(v=>v.hidden=v.id!==view+'-view');
  $$('.nav-item').forEach(n=>n.classList.toggle('active',n.dataset.view===view));
  if(view==='region') loadRegion();if(view==='chat') loadChats();if(view==='profile') loadMe();
  if(view==='map') initMap();
  $('#fab').style.display= view==='region'?'grid':'none';
}
async function loadRegion(){
  try{const data=await api('/api/quests');quests=data.quests||[];renderQuests()}catch(e){toast(e.message)}
}
function renderQuests(filter='all'){
  const list=$('#quest-list');const now=Date.now();
  let rows=quests.filter(q=>{
    if(filter==='now') return new Date(q.starts_at).getTime()<=now;
    if(filter==='today') return new Date(q.starts_at).toDateString()===new Date().toDateDateString?.() || new Date(q.starts_at).toDateString()===new Date().toDateString();
    return true;
  });
  if(!rows.length){list.innerHTML='<div class="empty-state"><strong>Keine Sidequests</strong><p>Starte die erste Aktion in deiner Region.</p></div>';return}
  list.innerHTML=rows.map(q=>{
    const date=new Date(q.starts_at);
    const time=date.toLocaleTimeString('de-DE',{hour:'2-digit',minute:'2-digit'});
    const day=date.toLocaleDateString('de-DE',{weekday:'short',day:'numeric',month:'short'});
    return `<article class="quest-card" data-id="${q.id}">
      <div class="quest-card-head"><div><p class="eyebrow">${day.toUpperCase()} · ${time} UHR</p><h2>${escapeHtml(q.title)}</h2></div><div class="quest-avatar">${initials(q.creator_name)}</div></div>
      <p>${escapeHtml(q.description||'Gemeinsam etwas erleben.')}</p>
      <div class="quest-meta"><span>von @${escapeHtml(q.creator_username)}</span><span class="participant-count">${q.participant_count}/${q.max_participants} dabei</span></div>
      <div class="quest-actions">${q.user_id===currentUser.id?`<button data-action="end">Beenden</button>`:`<button class="join" data-action="join">Teilnehmen</button>`}<button data-action="details">Details</button></div>
    </article>`;
  }).join('');
}
function escapeHtml(value){const div=document.createElement('div');div.textContent=value;return div.innerHTML}
async function loadChats(){
  try{
    const data=await api('/api/conversations');
    const friendData=await api('/api/friends');
    const incoming=(friendData.friends||[]).filter(f=>f.status==='pending' && f.requester_id!==currentUser.id);
    $('#friend-request-count').textContent=incoming.length?`${incoming.length} offene Anfrage${incoming.length===1?'':'n}`:'Keine offenen Anfragen';
    $('#incoming-requests').innerHTML=incoming.map(user=>`<div class="incoming-request" data-user-id="${user.id}">
      <div class="friend-row-avatar">${initials(user.name)}</div>
      <div class="incoming-request-meta"><strong>${escapeHtml(user.name)}</strong><small>@${escapeHtml(user.username)}</small></div>
      <button data-chat-action="accept">Annehmen</button>
    </div>`).join('');
    const list=$('#conversation-list');
    if(!data.conversations.length){list.innerHTML='<div class="empty-state"><strong>Noch keine Chats</strong><p>Neue Kontakte entstehen im echten Leben.</p></div>';return}
    list.innerHTML=data.conversations.map(c=>`<button class="conversation" data-id="${c.id}"><div class="conversation-avatar">${initials(c.title||'Chat')}</div><div class="conversation-meta"><strong>${escapeHtml(c.title||'Direktchat')}</strong><small>Chat öffnen</small></div></button>`).join('');
  }catch(e){toast(e.message)}
}
async function openChat(id,title){
  currentConversation=id;$('#chat-title').textContent=title||'Direktchat';$('#chat-panel').hidden=false;
  try{const data=await api(`/api/conversations/${id}/messages`);renderMessages(data.messages)}catch(e){toast(e.message)}
}
function renderMessages(messages){
  $('#messages').innerHTML=messages.map(m=>`<div class="bubble ${m.sender_id===currentUser.id?'mine':''}"><span>${escapeHtml(decodeLocal(m.ciphertext))}</span><small>${new Date(m.created_at).toLocaleTimeString('de-DE',{hour:'2-digit',minute:'2-digit'})}</small></div>`).join('');
  $('#messages').scrollTop=$('#messages').scrollHeight;
}
function decodeLocal(ciphertext){if(!ciphertext)return '';try{return atob(ciphertext)===ciphertext?'Nachricht verschlüsselt':atob(ciphertext)}catch{return 'Nachricht verschlüsselt'}}
async function initMap(){
  try{const data=await api('/api/map/friends');const map=$('#map');map.querySelectorAll('.map-marker').forEach(m=>m.remove());
    if(window.maplibregl && !map._maplibre){
      map._maplibre=new maplibregl.Map({container:map,style:'https://tiles.openfreemap.org/styles/bright',center:[13.405,52.52],zoom:12});
    }
    data.friends.forEach((f,i)=>{const m=document.createElement('div');m.className='map-marker';m.style.left=(30+(i*17)%55)+'%';m.style.top=(24+(i*21)%50)+'%';m.innerHTML=`<span>${initials(f.name)}</span>`;map.appendChild(m)})
  }catch(e){}
}
async function toggleLocation(){
  if(!navigator.geolocation){toast('Standortdienste werden nicht unterstützt');return}
  const btn=$('#location-toggle');
  if(btn.classList.toggle('on')){
    navigator.geolocation.getCurrentPosition(async pos=>{
      await api('/api/map/location',{method:'POST',body:JSON.stringify({enabled:true,latitude:pos.coords.latitude,longitude:pos.coords.longitude,expires_at:new Date(Date.now()+3600000).toISOString().slice(0,19).replace('T',' ')})});
      $('#map-status').textContent='Standort wird eine Stunde geteilt';toast('Standortfreigabe aktiviert');
      initMap();
    },()=>{btn.classList.remove('on');$('#map-status').textContent='Standortzugriff wurde verweigert'});
  }else{await api('/api/map/location',{method:'POST',body:JSON.stringify({enabled:false})});$('#map-status').textContent='Standortfreigabe ist deaktiviert';toast('Standortfreigabe deaktiviert')}
}

let friendDirectory=[];
async function openFriends(){
  $('#friends-modal').showModal();
  await loadFriendDirectory();
}
async function loadFriendDirectory(query=''){
  try{
    const suffix=query?('?q='+encodeURIComponent(query)):'';
    const data=await api('/api/users/search'+suffix);
    friendDirectory=data.users||[];
    renderFriendDirectory(friendDirectory);
  }catch(e){toast(e.message)}
}
function renderFriendDirectory(users){
  const list=$('#friend-directory');
  if(!users.length){
    list.innerHTML='<div class="empty-state"><strong>Keine Accounts gefunden</strong><p>Probiere einen anderen Namen.</p></div>';
    return;
  }
  list.innerHTML=users.map(user=>{
    const status=user.friendship_status;
    const requester=Number(user.friendship_requester_id);
    let action='';
    if(status==='accepted') action='<button class="friend-action" disabled>Freunde</button>';
    else if(status==='pending' && requester===currentUser.id) action='<button class="friend-action" disabled>Anfrage gesendet</button>';
    else if(status==='pending') action=`<button class="friend-action accept" data-friend-action="accept" data-user-id="${user.id}">Annehmen</button>`;
    else action=`<button class="friend-action add" data-friend-action="request" data-user-id="${user.id}">Anfragen</button>`;
    return `<div class="friend-row">
      <div class="friend-row-avatar">${initials(user.name)}</div>
      <div class="friend-row-meta"><strong>${escapeHtml(user.name)}</strong><small>@${escapeHtml(user.username)}</small></div>
      ${action}
    </div>`;
  }).join('');
}

async function openAdmin(){
  $('#admin-modal').showModal();
  await loadAdmin();
}
async function loadAdmin(){
  try{
    const data=await api('/api/admin/overview');
    $('#admin-counts').innerHTML=[
      ['Accounts',data.counts.users],['Sidequests',data.counts.quests],['Nachrichten',data.counts.messages]
    ].map(([label,value])=>`<div class="admin-count"><strong>${value}</strong><span>${label}</span></div>`).join('');
    const settings=Object.fromEntries(data.settings.map(s=>[s.setting_key,s.setting_value]));
    $('#admin-settings-form [name=app_name]').value=settings.app_name||'SIDEQUEST';
    $('#admin-settings-form [name=registration_enabled]').value=settings.registration_enabled||'true';
    $('#admin-users').innerHTML=data.users.map(user=>{
      const isCurrent=user.id===currentUser.id;
      return `<div class="friend-row">
        <div class="friend-row-avatar">${initials(user.name)}</div>
        <div class="friend-row-meta"><strong>${escapeHtml(user.name)}${user.is_admin?' · Admin':''}</strong><small>@${escapeHtml(user.username)}</small></div>
        <div class="admin-user-actions">
          ${isCurrent?'':`<button data-admin-action="${user.is_admin?'demote':'promote'}" data-user-id="${user.id}">${user.is_admin?'Degradieren':'Admin machen'}</button>`}
          ${isCurrent?'':`<button class="danger" data-admin-action="delete" data-user-id="${user.id}">Löschen</button>`}
        </div>
      </div>`;
    }).join('');
  }catch(e){toast(e.message)}
}

$('#auth-form').addEventListener('submit',async e=>{
 e.preventDefault();const fd=new FormData(e.target),mode=$('.auth-tab.active').dataset.auth;
 const payload={username:fd.get('username'),password:fd.get('password')};if(mode==='register')payload.name=fd.get('name');
 $('#auth-error').hidden=true;
 try{await api(`/api/auth/${mode}`,{method:'POST',body:JSON.stringify(payload)});await bootstrap()}catch(err){$('#auth-error').textContent=err.message;$('#auth-error').hidden=false}
});
$$('.auth-tab').forEach(t=>t.addEventListener('click',()=>{
 $$('.auth-tab').forEach(x=>x.classList.toggle('active',x===t));const reg=t.dataset.auth==='register';
 $('.name-field').hidden=!reg;$('#auth-title').textContent=reg?'Direkt loslegen':'Willkommen zurück';$('#auth-subtitle').textContent=reg?'Dein nächstes Abenteuer wartet.':'Wieder rausgehen. Gemeinsam.';$('#auth-form [type=submit]').textContent=reg?'Konto erstellen':'Anmelden';
}));
$$('.nav-item').forEach(b=>b.addEventListener('click',()=>showView(b.dataset.view)));
$$('[data-view]').forEach(b=>b.addEventListener('click',()=>showView(b.dataset.view)));
$('#profile-button').addEventListener('click',()=>showView('profile'));$('#profile-back').addEventListener('click',()=>showView('region'));
$('#logout-button').addEventListener('click',async()=>{try{await api('/api/auth/logout',{method:'POST',body:'{}'});location.reload()}catch(e){toast(e.message)}});
$('#profile-form').addEventListener('submit',async e=>{e.preventDefault();const fd=new FormData(e.target);try{await api('/api/users/me',{method:'PATCH',body:JSON.stringify({name:fd.get('name'),age:fd.get('age'),timezone:fd.get('timezone')})});await loadMe();toast('Profil gespeichert')}catch(err){toast(err.message)}});
$('#open-admin').addEventListener('click',openAdmin);
$('#admin-close').addEventListener('click',()=>$('#admin-modal').close());
$('#admin-settings-form').addEventListener('submit',async e=>{
  e.preventDefault();
  const fd=new FormData(e.target);
  try{
    await api('/api/admin/settings',{method:'PATCH',body:JSON.stringify({app_name:fd.get('app_name'),registration_enabled:fd.get('registration_enabled')})});
    toast('Admin-Einstellungen gespeichert');
  }catch(err){toast(err.message)}
});
$('#admin-users').addEventListener('click',async e=>{
  const button=e.target.closest('[data-admin-action]');
  if(!button)return;
  const userId=Number(button.dataset.userId);
  try{
    if(button.dataset.adminAction==='delete'){
      if(!confirm('Dieses Konto wirklich löschen?'))return;
      await api('/api/admin/users/'+userId,{method:'DELETE'});
    }else{
      await api('/api/admin/users/'+userId,{method:'PATCH',body:JSON.stringify({is_admin:button.dataset.adminAction==='promote'})});
    }
    await loadAdmin();
    toast('Account aktualisiert');
  }catch(err){toast(err.message)}
});
$('#open-friends').addEventListener('click',openFriends);
$('#chat-open-friends').addEventListener('click',openFriends);
$('#chat-open-requests').addEventListener('click',()=>{
  if(!$('#incoming-requests').children.length){toast('Keine offenen Freundschaftsanfragen');return}
  $('#incoming-requests').scrollIntoView({behavior:'smooth',block:'center'});
});
$('#incoming-requests').addEventListener('click',async e=>{
  const button=e.target.closest('[data-chat-action="accept"]');
  if(!button)return;
  const row=button.closest('[data-user-id]');
  try{
    await api('/api/friends/accept',{method:'POST',body:JSON.stringify({user_id:Number(row.dataset.userId)})});
    toast('Freundschaft angenommen');
    await loadChats();
  }catch(err){toast(err.message)}
});
$('#friends-close').addEventListener('click',()=>$('#friends-modal').close());
$('#friend-search-input').addEventListener('input',e=>loadFriendDirectory(e.target.value.trim()));
$('#friend-directory').addEventListener('click',async e=>{
  const button=e.target.closest('[data-friend-action]');
  if(!button)return;
  const userId=Number(button.dataset.userId);
  try{
    if(button.dataset.friendAction==='accept'){
      await api('/api/friends/accept',{method:'POST',body:JSON.stringify({user_id:userId})});
      toast('Freundschaft angenommen');
    }else{
      await api('/api/friends/request',{method:'POST',body:JSON.stringify({user_id:userId})});
      toast('Freundschaftsanfrage gesendet');
    }
    await loadFriendDirectory($('#friend-search-input').value.trim());
  }catch(err){toast(err.message)}
});
$('#create-quest').addEventListener('click',()=>$('#quest-modal').showModal());$('#fab').addEventListener('click',()=>$('#quest-modal').showModal());$$('.modal-close').forEach(b=>b.addEventListener('click',()=>$('#quest-modal').close()));
$('#quest-form').addEventListener('submit',async e=>{
 e.preventDefault();const fd=new FormData(e.target);const data={};fd.forEach((v,k)=>data[k]=v);data.latitude=0;data.longitude=0;
 data.starts_at=data.starts_at.replace('T',' ')+':00';data.expires_at=data.expires_at.replace('T',' ')+':00';data.max_participants=Number(data.max_participants);
 try{await api('/api/quests',{method:'POST',body:JSON.stringify(data)});$('#quest-modal').close();e.target.reset();await loadRegion();toast('Sidequest veröffentlicht')}catch(err){toast(err.message)}
});
$('#quest-list').addEventListener('click',async e=>{
 const button=e.target.closest('button');if(!button)return;const card=button.closest('.quest-card');const id=Number(card.dataset.id);
 if(button.dataset.action==='join'){try{await api(`/api/quests/${id}/join`,{method:'POST',body:'{}'});await loadRegion();toast('Du bist dabei')}catch(err){toast(err.message)}}
 if(button.dataset.action==='details'){try{const data=await api(`/api/quests/${id}`);toast(`${data.quest.participant_count} Teilnehmer · ${data.quest.creator_name}`)}catch(err){toast(err.message)}}
});
$$('.filter-chip').forEach(b=>b.addEventListener('click',()=>{$$('.filter-chip').forEach(x=>x.classList.toggle('active',x===b));renderQuests(b.dataset.filter)}));
$('#location-toggle').addEventListener('click',toggleLocation);
$('#new-chat').addEventListener('click',async()=>{const name=prompt('Benutzername oder Name für den neuen Chat');if(!name)return;try{const found=await api('/api/users/search?q='+encodeURIComponent(name));if(!found.users.length)return toast('Keine Person gefunden');const data=await api('/api/conversations',{method:'POST',body:JSON.stringify({member_ids:[found.users[0].id]})});await openChat(data.id,found.users[0].name)}catch(e){toast(e.message)}});
$('#conversation-list').addEventListener('click',e=>{const c=e.target.closest('.conversation');if(c)openChat(Number(c.dataset.id),c.querySelector('strong').textContent)});
$('#chat-back').addEventListener('click',()=>$('#chat-panel').hidden=true);
$('#message-form').addEventListener('submit',async e=>{
 e.preventDefault();const input=$('#message-input'),text=input.value.trim();if(!text||!currentConversation)return;
 try{await api(`/api/conversations/${currentConversation}/messages`,{method:'POST',body:JSON.stringify({ciphertext:btoa(text),nonce:''})});input.value='';const data=await api(`/api/conversations/${currentConversation}/messages`);renderMessages(data.messages)}catch(err){toast(err.message)}
});
bootstrap();

if('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(()=>{});
