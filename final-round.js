'use strict';
// Host-only collection and manual scoring for online final challenges.
let remoteFinal=null;
const localShowFinal=showFinal, localRemoteState=applyRemoteState, beforeFinalNavigate=navigate;
function finalRoomRequest(name,target){
 const call=()=>QB.rpc(name,{p_id:target.id,p_token:target.host_token});
 const result=actionQueue.then(call,call);actionQueue=result.catch(()=>{});return result;
}
function finalStillActive(f){return remoteFinal===f&&room===f.room&&screen==='play'&&modal.open;}
function renderRemoteFinal(){
 const f=remoteFinal;if(!f||!finalStillActive(f))return;
 const final=gameState.game.final, players=gameState.players, submitted=new Set(f.submitted);
 const progress=players.filter(p=>submitted.has(p.slot)).length;
 let controls='';
 if(f.phase==='opening')controls='<p role="status">Opening answer entry on players’ phones…</p>';
 if(f.phase==='error')controls='<p class="final-error" role="status">'+esc(f.error)+'</p><div class="actions"><button class="primary" data-action="final-phone-retry">Retry</button><button class="secondary" data-action="final-phone-skip">Finish without final challenge</button></div>';
 if(f.phase==='collecting'||f.phase==='locking'){
  controls='<div class="final-progress"><div><strong>'+progress+' / '+players.length+' submitted</strong><p>Players enter their answers on their phones. Answers stay hidden until you reveal.</p></div><div class="progress"><i style="width:'+100*progress/players.length+'%"></i></div></div><div class="final-roster">'+players.map(p=>'<div class="final-player-status"><strong>'+esc(p.name)+'</strong><span class="final-status '+(submitted.has(p.slot)?'submitted':'waiting')+'">'+(submitted.has(p.slot)?'✓ Submitted':'Waiting…')+'</span></div>').join('')+'</div>'+(f.error?'<p class="final-error" role="status">'+esc(f.error)+'</p>':'')+'<button class="primary" data-action="final-phone-reveal" '+(f.phase==='locking'?'disabled':'')+'>'+(f.phase==='locking'?'Locking answers…':'Reveal solution & grade')+'</button>';
 }
 if(f.phase==='grading'){
  const answers=new Map(f.responses.map(a=>[a.slot,a.answer]));
  controls='<div class="answer host-answer"><span class="eyebrow">Correct answer · host only</span>'+esc(final.answer)+'</div><p>Review each response and choose correct or incorrect yourself.</p><div class="final-review">'+players.map((p,i)=>{const answer=answers.get(p.slot),grade=f.grades[i];return '<article class="final-review-card"><h3>'+esc(p.name)+'</h3><div class="typed-answer">'+(answer===undefined?'<span class="muted">No answer submitted</span>':esc(answer))+'</div><div class="actions"><button class="good '+(grade==='correct'?'grade-selected':'')+'" data-action="final-phone-grade" data-index="'+i+'" data-grade="correct" aria-pressed="'+(grade==='correct')+'">✓ Correct +500</button><button class="bad '+(grade==='incorrect'?'grade-selected':'')+'" data-action="final-phone-grade" data-index="'+i+'" data-grade="incorrect" aria-pressed="'+(grade==='incorrect')+'">✕ Incorrect · 0</button></div></article>';}).join('')+'</div><button class="primary" data-action="final-phone-finish" '+(players.some((_,i)=>!f.grades[i])?'disabled':'')+'>Finish & view results</button>';
 }
 modal.innerHTML='<div class="dialog-head"><div><div class="eyebrow">Final challenge · Phone answers</div><h2>'+esc(final.category||'Final challenge')+' · 500 points</h2></div></div><div class="clue-body final-clue"><h2>'+esc(final.question)+'</h2></div><div class="dialog-controls">'+controls+'</div>';
}
async function openRemoteFinal(){
 const f=remoteFinal;if(!f||!finalStillActive(f))return;
 f.phase='opening';f.error='';renderRemoteFinal();
 try{
  const state=await finalRoomRequest('final_open',f.room);
  if(!finalStillActive(f))return;
  f.room.watch?.accept(state);f.submitted=(f.room.state?.version>=state.version?f.room.state:state).final_submitted||[];f.phase='collecting';renderRemoteFinal();
 }catch(e){if(finalStillActive(f)){f.phase='error';f.error='Could not open phone answers: '+e.message+'. Check that the v0.6 SQL migration has been run.';renderRemoteFinal();}}
}
showFinal=function(){
 if(!room){localShowFinal();return;}
 remoteFinal={room,phase:'opening',submitted:[],responses:[],grades:{},error:''};
 modal.showModal();renderRemoteFinal();openRemoteFinal();
};
applyRemoteState=function(state){
 localRemoteState(state);
 const f=remoteFinal;if(!f||!finalStillActive(f))return;
 if((state.phase==='final_open'||state.phase==='final_closed')&&Array.isArray(state.final_submitted)){
  f.submitted=state.final_submitted;
  if(f.phase==='collecting'||f.phase==='locking')renderRemoteFinal();
 }
};
async function revealRemoteFinal(){
 const f=remoteFinal;if(!f||f.phase!=='collecting'||!finalStillActive(f))return;
 const missing=gameState.players.filter(p=>!f.submitted.includes(p.slot)).length;
 if(missing&&!confirm(missing+' player'+(missing===1?' has':'s have')+' not submitted yet. Lock and reveal anyway?'))return;
 f.phase='locking';f.error='';renderRemoteFinal();
 try{
  const result=await finalRoomRequest('final_lock',f.room);
  if(!finalStillActive(f))return;
  f.room.watch?.accept(result.state);f.submitted=result.state.final_submitted||[];f.responses=result.responses||[];f.phase='grading';renderRemoteFinal();
 }catch(e){if(finalStillActive(f)){f.phase='collecting';f.error='Could not reveal answers: '+e.message+'. Try again.';renderRemoteFinal();}}
}
navigate=function(next){remoteFinal=null;beforeFinalNavigate(next);};
document.addEventListener('click',e=>{
 const btn=e.target.closest('[data-action]');if(!btn||!remoteFinal||!finalStillActive(remoteFinal))return;
 const f=remoteFinal;
 switch(btn.dataset.action){
 case 'final-phone-retry':if(f.phase==='error')openRemoteFinal();break;
 case 'final-phone-reveal':revealRemoteFinal();break;
 case 'final-phone-grade':if(f.phase==='grading'&&['correct','incorrect'].includes(btn.dataset.grade)&&gameState.players[Number(btn.dataset.index)]){f.grades[Number(btn.dataset.index)]=btn.dataset.grade;renderRemoteFinal();}break;
 case 'final-phone-finish':if(f.phase==='grading'&&!gameState.finalDone&&gameState.players.every((_,i)=>f.grades[i])){gameState.players.forEach((p,i)=>{if(f.grades[i]==='correct')p.score+=500;});gameState.finalDone=true;results();}break;
 case 'final-phone-skip':if(f.phase==='error'&&confirm('Finish the game without final challenge points?'))results();break;
 }
});
