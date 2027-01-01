'use strict';
const root=document.getElementById('audience-app');
const safe=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const number=x=>Number(x||0).toLocaleString('en-US');
const target=location.origin==='null'?'*':location.origin;
let lastMessage=0,lastSerialized='',current=null,lastQR=null;
function scores(players,winner){
 return '<div class="audience-scores" style="--player-count:'+Math.max(1,players.length)+'">'+players.map(p=>'<div class="audience-score '+(winner&&p.name===winner?'audience-winner':'')+'"><span>'+safe(p.name)+'</span><strong>'+number(p.score)+'</strong></div>').join('')+'</div>';
}
function show(state){
 const json=JSON.stringify(state);if(json===lastSerialized)return;lastSerialized=json;current=state;
 if(state.view==='waiting'){root.innerHTML='<div class="audience-centered"><div class="display-logo">Quiz<span>Board</span></div><p>Waiting for the host to begin.</p></div>';return;}
 if(state.view==='lobby'){root.innerHTML='<div class="audience-centered"><div class="eyebrow">Join the game</div><h1>'+safe(state.title)+'</h1><div class="display-room-code">'+safe(state.code)+'</div><div id="display-qr" class="display-qr"></div><p>Scan or enter the room code on your phone.</p><div class="audience-joined">'+state.players.map(p=>'<span>'+safe(p.name)+'</span>').join('')+'</div></div>';const qr=root.querySelector('#display-qr');if(window.QRCode&&state.joinUrl){new QRCode(qr,{text:state.joinUrl,width:150,height:150,colorDark:'#101b35',colorLight:'#ffffff'});}else{qr.hidden=true;setTimeout(()=>{if(current===state&&window.QRCode&&state.joinUrl&&qr.isConnected){qr.hidden=false;new QRCode(qr,{text:state.joinUrl,width:150,height:150,colorDark:'#101b35',colorLight:'#ffffff'});}},1000);}return;}
 if(state.view==='results'){const winners=state.players.filter(p=>p.score===state.players[0]?.score).map(p=>p.name);root.innerHTML='<div class="audience-centered"><div class="eyebrow">Game complete</div><h1>'+safe(winners.join(' & '))+(winners.length===1?' wins!':' tie!')+'</h1><div class="display-results">'+state.players.map(p=>'<div class="result-row"><strong>'+safe(p.name)+'</strong><strong>'+number(p.score)+' pts</strong></div>').join('')+'</div></div>';return;}
 const header='<div class="audience-title"><h1>'+safe(state.title)+'</h1><span>Round '+state.round+' / '+state.roundCount+'</span></div>';
 if(state.view==='board'){
  let cells=state.categories.map(c=>'<div class="category">'+safe(c.name)+'</div>').join('');
  for(let r=0;r<5;r++)for(const c of state.categories){const tile=c.tiles[r];cells+='<div class="tile '+(tile.used||!tile.available?'used':'')+'">'+(tile.used?'✓':!tile.available?'—':number(tile.value))+'</div>';}
  root.innerHTML=header+'<div class="audience-board" style="--columns:'+state.categories.length+'">'+cells+'</div>'+scores(state.players);return;
 }
 if(state.view==='clue'){
  let status='';
  if(state.phase==='open')status='<span class="display-status open">BUZZERS OPEN · '+number(state.seconds)+'s</span>';
  else if(state.phase==='locked')status='<span class="display-status winner">'+safe(state.winner)+' buzzed first!</span>';
  else if(state.phase==='finished')status='<span class="display-status">Clue complete</span>';
  else if(state.phase==='final')status='<span class="display-status">'+(state.finalWagering?'Lock your game-point amount before the clue is revealed':state.finalMode==='phone'?(state.finalLocked?'Answers locked · Host grading':'Type your answer on your phone'):'Write your answer')+'</span>'; 
  else if(state.phase==='closed')status='<span class="display-status">Buzzers closed</span>';
  else status='<span class="display-status">Get ready</span>';
  root.innerHTML=header+'<div class="audience-clue"><div class="eyebrow">'+safe(state.category)+(state.phase==='final'?' · Final challenge':' · '+number(state.value)+' points')+(state.bonus?' · Bonus':'')+'</div><h2>'+safe(state.question)+'</h2>'+status+'</div>'+scores(state.players,state.winner);return;
 }
}
window.addEventListener('message',e=>{
 if(e.source!==window.opener||(target!=='*'&&e.origin!==target))return;
 if(e.data?.type==='QB_AUDIENCE_STATE'&&e.data.data){lastMessage=Date.now();show(e.data.data);}
 if(e.data?.type==='QB_AUDIENCE_CLOSED'){lastMessage=0;show({view:'waiting'});}
});
function ready(){try{if(window.opener&&!window.opener.closed)window.opener.postMessage({type:'QB_AUDIENCE_READY'},target);}catch{}}
setInterval(()=>{if(!lastMessage||Date.now()-lastMessage>5000){if(!window.opener||window.opener.closed)show({view:'waiting'});else ready();}},1000);
document.getElementById('display-fullscreen').onclick=()=>{if(document.fullscreenElement)document.exitFullscreen?.();else document.documentElement.requestFullscreen?.().catch(()=>{});};
document.addEventListener('keydown',e=>{if(e.key.toLowerCase()==='f'&&!e.ctrlKey&&!e.metaKey)document.getElementById('display-fullscreen').click();});
show({view:'waiting'});ready();
