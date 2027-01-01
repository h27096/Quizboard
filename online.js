'use strict';
// Integrate a remote room into the existing local host workflow.
let room=null, roomCreating=false, roomStarting=false, actionQueue=Promise.resolve();
const original={setup,canLeave,navigate,openClue,arm,buzz,closeClue,stopBuzz,revealClue,judge,renderPlay};
const phoneLink=code=>new URL('buzzer.html?room='+encodeURIComponent(code),location.href).href;
function hostAction(action,target=room){
 if(!target)return Promise.resolve(null);
 const execute=async()=>{const data=await QB.rpc('host_action',{p_id:target.id,p_token:target.host_token,p_action:action});if(room===target)target.watch?.accept(data);return data;};
 const request=actionQueue.then(execute,execute);actionQueue=request.catch(()=>{});return request;
}
function disconnectRoom(){
 const target=room;if(!target)return;room=null;target.watch?.stop();hostAction('end',target).catch(()=>{});
}
canLeave=function(){if(screen==='lobby')return confirm('Close this room and disconnect the players?');return original.canLeave();};
navigate=function(next){if(room&&((screen==='lobby'&&next!=='play'&&next!=='lobby')||(screen==='play'&&next!=='play')))disconnectRoom();original.navigate(next);};
setup=function(g){original.setup(g);if(screen==='setup'){const form=document.getElementById('setup-form');form.insertAdjacentHTML('beforeend','<div class="online-choice"><h3>Use phones as buzzers</h3><p>Players join with a room code. The main screen keeps the game board.</p><button type="button" class="secondary" data-action="create-room">Create phone room →</button></div>');}};
async function createRoom(btn){
 if(roomCreating||screen!=='setup')return;roomCreating=true;btn.disabled=true;btn.textContent='Creating room…';
 try{
  const result=await QB.rpc('create_room');
  if(screen!=='setup'){hostAction('end',result).catch(()=>{});return;}
  navigate('lobby');room={...result,players:[],state:null,status:'Connecting…',rosterVersion:-1};
  const target=room;
  renderLobby();
  target.watch=QB.watch(target.id,s=>{target.state=s;if(screen==='lobby')loadRoster(target,s.version);else if(screen==='play')applyRemoteState(s);},status=>{if(room!==target)return;target.status=status;const el=document.getElementById('room-connection');if(el)el.textContent=status;});
  await loadRoster(target,0);
 }catch(e){toast('Could not create room: '+e.message);if(screen==='setup'){btn.disabled=false;btn.textContent='Create phone room →';}}
 finally{roomCreating=false;}
}
function renderLobby(){
 const r=room;if(!r)return;
 const link=phoneLink(r.code);
 app.innerHTML='<section class="setup lobby"><div class="eyebrow">Phone buzzers</div><h1>Join this room</h1><p>Open the link on each phone, then enter a nickname.</p><div class="panel"><div class="room-heading"><div><span class="muted">Room code</span><div class="room-code">'+esc(r.code)+'</div></div><span id="room-connection" class="tag">'+esc(r.status)+'</span></div><div class="invite-row"><div id="room-qr" aria-label="Scan to join"></div><div><a class="invite-link" href="'+esc(link)+'" target="_blank" rel="noopener">'+esc(link)+'</a><p>Scan the QR or open the link.</p><button data-action="copy-room" class="secondary">Copy invite link</button></div></div></div><div class="panel"><div class="section-head lobby-head"><h2>Players <span id="roster-count">0/6</span></h2></div><div id="roster-list"></div><div class="actions"><button class="secondary" data-action="home">Close room</button><button id="start-online" class="primary" data-action="start-online" disabled>Start game</button></div></div></section>';
 const qr=document.getElementById('room-qr');if(window.QRCode)new window.QRCode(qr,{text:link,width:132,height:132,colorDark:'#101b35',colorLight:'#ffffff'});else {qr.hidden=true;setTimeout(()=>{if(room===r&&document.getElementById('room-qr')===qr&&window.QRCode){qr.hidden=false;new window.QRCode(qr,{text:link,width:132,height:132,colorDark:'#101b35',colorLight:'#ffffff'});}},1000);}
 renderRoster();
}
function renderRoster(){
 if(!room||screen!=='lobby')return;
 document.getElementById('roster-count').textContent=room.players.length+'/6';
 document.getElementById('roster-list').innerHTML=room.players.length?room.players.map(p=>'<div class="result-row"><strong>'+esc(p.nickname)+'</strong><kbd>'+p.slot+'</kbd></div>').join(''):'<p class="empty">Waiting for players…</p>';
 document.getElementById('start-online').disabled=roomStarting||!room.players.length;
}
async function loadRoster(target,version){
 try{const list=await QB.rpc('roster',{p_id:target.id,p_token:target.host_token});if(room!==target||version<target.rosterVersion)return;target.rosterVersion=version;target.players=list;renderRoster();}catch(e){if(room===target)toast(e.message);}
}
async function startOnline(){
 if(!room||roomStarting||!room.players.length)return;roomStarting=true;renderRoster();const target=room;
 try{await hostAction('start');const playerList=await QB.rpc('roster',{p_id:target.id,p_token:target.host_token});if(room!==target)return;
  target.players=playerList;navigate('play');gameState={game:setupGame,players:playerList.map(p=>({name:p.nickname,slot:p.slot,score:0})),round:0,used:new Set(),finalDone:false};renderPlay();
 }catch(e){toast(e.message);}finally{roomStarting=false;renderRoster();}
}
renderPlay=function(){original.renderPlay();if(room&&screen==='play'){const h=app.querySelector('.play-head .actions');h?.insertAdjacentHTML('afterbegin','<span id="room-connection" class="tag">Room '+esc(room.code)+' · '+esc(room.status)+'</span>');}};
openClue=function(c,r){
 original.openClue(c,r);if(!room||!active)return;
 const a=active;a.phase='preparing';renderClue();
 hostAction('prepare').then(s=>{if(active!==a)return;a.epoch=s.epoch;a.phase='waiting';applyRemoteState(room.state?.epoch===s.epoch?room.state:s);}).catch(e=>{if(active===a){a.phase='closed';renderClue();toast('Could not prepare buzzers: '+e.message+'. Run the v0.7 SQL migration.');}});
};
function applyRemoteState(state){
 if(!active||!room||active.epoch!==state.epoch||!['waiting','arming','open','locked','stopping'].includes(active.phase))return;
 const before=active.phase,oldEarly=active.early.length;active.early=(state.early||[]).map(slot=>gameState.players.findIndex(p=>p.slot===slot)).filter(i=>i>=0);
 if(state.phase==='waiting'){if(before==='waiting'||before==='arming'){if(before==='waiting')renderClue();}return;}
 if(state.phase==='open'){
  active.phase='open';active.winner=null;
  if(before==='open'){if(oldEarly!==active.early.length)renderClue();return;}
  clearInterval(clueTimer);const deadline=state.deadline?Date.parse(state.deadline):Date.now()+20000;
  const tick=()=>{if(!active||active.phase!=='open'){clearInterval(clueTimer);return;}active.seconds=Math.max(0,Math.ceil((deadline-Date.now())/1000));const seconds=$('#seconds');if(seconds)seconds.textContent=active.seconds;if(active.seconds===0){clearInterval(clueTimer);stopBuzz();}};
  active.seconds=Math.max(0,Math.ceil((deadline-Date.now())/1000));renderClue();clueTimer=setInterval(tick,200);tick();
 }else if(state.phase==='locked'){
  const index=gameState.players.findIndex(p=>p.slot===state.winner);if(index<0)return;clearInterval(clueTimer);active.phase='locked';active.winner=index;renderClue();
 }else if(state.phase==='closed'&&active.phase!=='arming'){
  clearInterval(clueTimer);active.phase='closed';renderClue();
 }
}
arm=function(){
 if(!room){original.arm();return;}if(!active||!['waiting','locked'].includes(active.phase))return;
 const a=active;const action=a.attempted.length?'retry':'open';clearInterval(clueTimer);a.phase='arming';a.winner=null;renderClue();
 hostAction(action).then(s=>{if(active===a&&a.phase==='arming')applyRemoteState(s);}).catch(e=>{if(active===a){a.phase='waiting';renderClue();toast(e.message);}});
};
buzz=function(i){
 if(!room){original.buzz(i);return;}if(!active||!['waiting','open'].includes(active.phase)||active.attempted.includes(i)||active.early.includes(i)||!gameState.players[i])return;
 const target=room,a=active;
 QB.rpc('buzz_v2',{p_id:target.id,p_token:target.host_token,p_epoch:a.epoch,p_slot:gameState.players[i].slot,p_early:a.phase==='waiting'}).then(s=>{if(room===target&&active===a)target.watch.accept(s);}).catch(e=>toast(e.message));
};
stopBuzz=function(){
 if(!room){original.stopBuzz();return;}if(!active||active.phase!=='open')return;
 const a=active;clearInterval(clueTimer);a.phase='stopping';renderClue();
 hostAction('stop').then(s=>{if(active===a&&a.phase==='stopping')applyRemoteState(s);}).catch(e=>{if(active===a){a.phase='open';renderClue();toast(e.message);}});
};
revealClue=function(){
 if(!room){original.revealClue();return;}if(!active)return;active.revealed=true;
 if(active.phase==='open'){stopBuzz();}else{if(active.phase==='waiting'){active.phase='closed';hostAction('stop').catch(e=>toast(e.message));}renderClue();}
};
closeClue=function(mark=false){if(room)hostAction('close').catch(e=>toast(e.message));original.closeClue(mark);};
document.addEventListener('click',e=>{const el=e.target.closest('[data-action]');if(!el)return;switch(el.dataset.action){case 'create-room':createRoom(el);break;case 'start-online':startOnline();break;case 'copy-room':if(room)navigator.clipboard?.writeText(phoneLink(room.code)).then(()=>toast('Invite link copied')).catch(()=>toast('Copy the link shown in the lobby.'));break;}});
