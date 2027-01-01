'use strict';
const root=document.getElementById('buzzer-app');
const codeFromLink=new URLSearchParams(location.search).get('room')||'';
const clean=s=>String(s||'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
let session=null, watch=null, current=null, sending=false, status='Connecting…', clock=null;
let finalDraft='',finalSending=false,finalError='',wagerDraft='',wagerSending=false,wagerError='';
function joinScreen(message=''){
 root.innerHTML='<section class="panel buzzer-join"><h1>Join a game</h1><p>Ask the host for the six-digit room code.</p><form id="join-form"><label class="field"><span>Room code</span><input id="room-code" inputmode="numeric" maxlength="6" pattern="[0-9]{6}" autocomplete="off" required value="'+clean(/^\d{6}$/.test(codeFromLink)?codeFromLink:'')+'"></label><label class="field"><span>Nickname</span><input id="nickname" maxlength="40" placeholder="Player name" autocomplete="off" required></label><button class="primary" type="submit">Join room</button></form><p id="join-error" role="status">'+clean(message)+'</p></section>';
 document.getElementById('join-form').onsubmit=async e=>{e.preventDefault();const b=e.currentTarget.querySelector('button');b.disabled=true;try{session=await QB.rpc('join_room',{p_code:document.getElementById('room-code').value.trim(),p_name:document.getElementById('nickname').value.trim()});try{sessionStorage.setItem('quizboard.buzzer',JSON.stringify({code:document.getElementById('room-code').value.trim(),session}));}catch{}startWatch();}catch(error){document.getElementById('join-error').textContent=error.message;b.disabled=false;}};
}
function playable(){return session&&['waiting','open'].includes(current?.phase)&&!(current.blocked||[]).includes(session.slot);}
function render(){
 if(!session)return;
 if(status!=='Room expired'&&current?.phase==='final_wager'){renderWagerPhone();return;}
 if(status!=='Room expired'&&['final_open','final_closed'].includes(current?.phase)){renderFinalPhone();return;}
 let title='Waiting for host',msg='Keep this page open.',color='waiting';
 if(current?.phase==='lobby'){title='You’re in!';msg='Waiting for the game to begin.';}
 if(current?.phase==='waiting'){title='BUZZ!';msg='Wait for the host to enable buzzers. Buzzing now locks you out for this clue.';color='waiting';}
 if(current?.phase==='open'){if(playable()){title='BUZZ!';msg='Tap as soon as you know the answer.';color='ready';}else{title='Locked out';msg='Wait for the next clue.';color='waiting';}}
 if(current?.phase==='locked'){if(current.winner===session.slot){title='FIRST!';msg='Say your answer to the host.';color='won';}else{title='Locked out';msg='Another player buzzed first.';}}
 if(['waiting','open','locked'].includes(current?.phase)&&(current.early||[]).includes(session.slot)){title='TOO EARLY';msg='Locked out for this clue. Wait for the next question.';color='waiting';}
 if(current?.phase==='ended'||status==='Room expired'){title='Game over';msg='Return to join another room.';color='waiting';}
 if(sending){title='…';msg='Sending your buzz…';}
 root.innerHTML='<div class="buzzer-top"><div><span class="eyebrow">Player '+session.slot+'</span><h2>'+clean(session.nickname)+'</h2></div><span class="tag" id="connection-status">'+clean(status)+'</span></div><div class="buzzer-stage"><button id="phone-buzz" class="phone-buzz '+color+'" '+(!playable()||sending?'disabled':'')+'>'+title+'</button><p>'+msg+'</p></div><button class="ghost" id="leave">Leave room</button>';
 document.getElementById('phone-buzz').addEventListener('pointerdown',e=>{if(e.button!==0)return;e.preventDefault();submitBuzz();});
 document.getElementById('phone-buzz').addEventListener('click',e=>{if(e.detail===0)submitBuzz();});
 document.getElementById('leave').onclick=leaveRoom;
}
function leaveRoom(){watch?.stop();clearInterval(clock);session=null;current=null;sending=false;finalDraft='';finalSending=false;finalError='';wagerDraft='';wagerSending=false;wagerError='';status='Connecting…';try{sessionStorage.removeItem('quizboard.buzzer');}catch{}joinScreen();}
function renderWagerPhone(){
 const submitted=(current.final_wagered||[]).includes(session.slot),max=Math.max(0,Number(current.final_limits?.[String(session.slot)]||0));
 const existing=document.getElementById('wager-phone-form');
 if(existing&&!submitted){document.getElementById('connection-status').textContent=status;let b=document.getElementById('wager-submit');b.disabled=wagerSending;b.textContent=wagerSending?'Locking…':'Lock point amount';document.getElementById('wager-error').textContent=wagerError;return;}
 let content=submitted?'<div class="final-phone-confirm"><h1>Points locked!</h1><p>Wait for the host to reveal the final clue.</p></div>':'<section class="panel final-phone-panel"><div class="eyebrow">Final challenge · game points only</div><h1>Choose your point amount</h1><p>Choose 0 to '+max.toLocaleString()+' earned points before seeing the question. A correct answer adds twice that amount; an incorrect answer subtracts twice that amount.</p><form id="wager-phone-form"><label class="field"><span>Points (0–'+max+')</span><input id="wager-input" type="number" inputmode="numeric" min="0" max="'+max+'" step="1" required value="'+clean(wagerDraft)+'"></label><button id="wager-submit" type="submit" class="primary" '+(wagerSending?'disabled':'')+'>Lock point amount</button><p id="wager-error" role="status">'+clean(wagerError)+'</p></form></section>';
 root.innerHTML='<div class="buzzer-top"><div><span class="eyebrow">Player '+session.slot+'</span><h2>'+clean(session.nickname)+'</h2></div><span class="tag" id="connection-status">'+clean(status)+'</span></div><div class="final-phone-stage">'+content+'</div><button class="ghost" id="leave">Leave room</button>';
 document.getElementById('leave').onclick=leaveRoom;
 const form=document.getElementById('wager-phone-form');if(form){const input=document.getElementById('wager-input');input.oninput=()=>wagerDraft=input.value;form.onsubmit=async e=>{e.preventDefault();if(wagerSending||!form.reportValidity())return;const amount=Number(input.value);if(!Number.isInteger(amount)||amount<0||amount>max||input.value==='')return;const player=session;wagerSending=true;wagerError='';renderWagerPhone();try{const next=await QB.rpc('final_wager',{p_id:player.id,p_token:player.token,p_slot:player.slot,p_amount:amount});if(session===player)watch.accept(next);}catch(error){if(session===player)wagerError=error.message;}finally{if(session===player){wagerSending=false;render();}}};}
}
function renderFinalPhone(){
 const submitted=(current.final_submitted||[]).includes(session.slot),locked=current.phase==='final_closed';
 const existing=document.getElementById('final-phone-form');
 // Do not replace the form while other players submit or the connection status changes.
 if(existing&&!submitted&&!locked){
  document.getElementById('connection-status').textContent=status;
  const btn=document.getElementById('final-phone-submit');btn.disabled=finalSending;btn.textContent=finalSending?'Submitting…':'Submit final answer';
  document.getElementById('final-phone-error').textContent=finalError;return;
 }
 let content='';
 if(submitted){finalDraft='';content='<div class="final-phone-confirm"><div class="eyebrow">✓ Submitted</div><h1>Answer locked!</h1><p>Your answer has been received. Wait for the host to reveal the solution.</p></div>';}
 else if(locked){finalDraft='';content='<div class="final-phone-confirm"><h1>Answers closed</h1><p>The host has locked the final challenge. Wait for the results.</p></div>';}
 else content='<section class="panel final-phone-panel"><div class="eyebrow">Final challenge · Your locked points</div><h1>Type your answer</h1><p>Read the clue on the shared screen. You can submit once, and your answer stays private.</p><form id="final-phone-form"><label class="field"><span>Your final answer</span><textarea id="final-phone-text" maxlength="500" rows="5" placeholder="Enter your answer…" required>'+clean(finalDraft)+'</textarea></label><button id="final-phone-submit" type="submit" class="primary" '+(finalSending?'disabled':'')+'>'+(finalSending?'Submitting…':'Submit final answer')+'</button><p class="final-error" id="final-phone-error" role="status">'+clean(finalError)+'</p></form></section>';
 root.innerHTML='<div class="buzzer-top"><div><span class="eyebrow">Player '+session.slot+'</span><h2>'+clean(session.nickname)+'</h2></div><span class="tag" id="connection-status">'+clean(status)+'</span></div><div class="final-phone-stage">'+content+'</div><button class="ghost" id="leave">Leave room</button>';
 document.getElementById('leave').onclick=leaveRoom;
 const form=document.getElementById('final-phone-form');
 if(form){const text=document.getElementById('final-phone-text');text.addEventListener('input',()=>{finalDraft=text.value;});form.onsubmit=e=>{e.preventDefault();submitFinalAnswer();};}
}
async function submitFinalAnswer(){
 if(!session||current?.phase!=='final_open'||finalSending||(current.final_submitted||[]).includes(session.slot))return;
 const answer=finalDraft.trim();if(!answer){finalError='Enter an answer before submitting.';renderFinalPhone();return;}
 const player=session;finalSending=true;finalError='';renderFinalPhone();
 try{const next=await QB.rpc('final_submit',{p_id:player.id,p_token:player.token,p_slot:player.slot,p_answer:answer});if(session===player)watch.accept(next);}
 catch(e){if(session===player)finalError=e.message||'Submission failed. Try again.';}
 finally{if(session===player){finalSending=false;render();}}
}
async function submitBuzz(){if(!playable()||sending)return;sending=true;const epoch=current.epoch,early=current.phase==='waiting';render();try{const next=await QB.rpc('buzz_v2',{p_id:session.id,p_token:session.token,p_epoch:epoch,p_slot:session.slot,p_early:early});if(session)watch.accept(next);}catch(e){status=e.message;}finally{sending=false;render();}}
function startWatch(){render();watch=QB.watch(session.id,s=>{current=s;render();},s=>{if(status!==s){status=s;render();}});}
try{const saved=JSON.parse(sessionStorage.getItem('quizboard.buzzer')||'null');if(saved&&(!codeFromLink||saved.code===codeFromLink)&&saved.session?.token)session=saved.session;}catch{}
if(session)startWatch();else joinScreen();
