'use strict';
const root=document.getElementById('buzzer-app');
const codeFromLink=new URLSearchParams(location.search).get('room')||'';
const clean=s=>String(s||'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
let session=null, watch=null, current=null, sending=false, status='Connecting…', clock=null;
function joinScreen(message=''){
 root.innerHTML='<section class="panel buzzer-join"><h1>Join a game</h1><p>Ask the host for the six-digit room code.</p><form id="join-form"><label class="field"><span>Room code</span><input id="room-code" inputmode="numeric" maxlength="6" pattern="[0-9]{6}" autocomplete="off" required value="'+clean(/^\d{6}$/.test(codeFromLink)?codeFromLink:'')+'"></label><label class="field"><span>Nickname</span><input id="nickname" maxlength="40" placeholder="Player name" autocomplete="off" required></label><button class="primary" type="submit">Join room</button></form><p id="join-error" role="status">'+clean(message)+'</p></section>';
 document.getElementById('join-form').onsubmit=async e=>{e.preventDefault();const b=e.currentTarget.querySelector('button');b.disabled=true;try{session=await QB.rpc('join_room',{p_code:document.getElementById('room-code').value.trim(),p_name:document.getElementById('nickname').value.trim()});try{sessionStorage.setItem('quizboard.buzzer',JSON.stringify({code:document.getElementById('room-code').value.trim(),session}));}catch{}startWatch();}catch(error){document.getElementById('join-error').textContent=error.message;b.disabled=false;}};
}
function playable(){return session&&current?.phase==='open'&&!current.blocked.includes(session.slot);}
function render(){
 if(!session)return;
 let title='Waiting for host',msg='Keep this page open.',color='waiting';
 if(current?.phase==='lobby'){title='You’re in!';msg='Waiting for the game to begin.';}
 if(current?.phase==='open'){if(playable()){title='BUZZ!';msg='Tap as soon as you know the answer.';color='ready';}else{title='Locked out';msg='Wait for the next clue.';color='waiting';}}
 if(current?.phase==='locked'){if(current.winner===session.slot){title='FIRST!';msg='Say your answer to the host.';color='won';}else{title='Locked out';msg='Another player buzzed first.';}}
 if(current?.phase==='ended'||status==='Room expired'){title='Game over';msg='Return to join another room.';color='waiting';}
 if(sending){title='…';msg='Sending your buzz…';}
 root.innerHTML='<div class="buzzer-top"><div><span class="eyebrow">Player '+session.slot+'</span><h2>'+clean(session.nickname)+'</h2></div><span class="tag" id="connection-status">'+clean(status)+'</span></div><div class="buzzer-stage"><button id="phone-buzz" class="phone-buzz '+color+'" '+(!playable()||sending?'disabled':'')+'>'+title+'</button><p>'+msg+'</p></div><button class="ghost" id="leave">Leave room</button>';
 document.getElementById('phone-buzz').addEventListener('pointerdown',e=>{if(e.button!==0)return;e.preventDefault();submitBuzz();});
 document.getElementById('phone-buzz').addEventListener('click',e=>{if(e.detail===0)submitBuzz();});
 document.getElementById('leave').onclick=()=>{watch?.stop();clearInterval(clock);session=null;current=null;sending=false;try{sessionStorage.removeItem('quizboard.buzzer');}catch{}joinScreen();};
}
async function submitBuzz(){if(!playable()||sending)return;sending=true;const epoch=current.epoch;render();try{const next=await QB.rpc('buzz',{p_id:session.id,p_token:session.token,p_epoch:epoch,p_slot:session.slot});if(session)watch.accept(next);}catch(e){status=e.message;}finally{sending=false;render();}}
function startWatch(){render();watch=QB.watch(session.id,s=>{current=s;render();},s=>{if(status!==s){status=s;render();}});}
try{const saved=JSON.parse(sessionStorage.getItem('quizboard.buzzer')||'null');if(saved&&(!codeFromLink||saved.code===codeFromLink)&&saved.session?.token)session=saved.session;}catch{}
if(session)startWatch();else joinScreen();
