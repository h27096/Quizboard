'use strict';
// Host-only collection and manual grading for the score-point final.
let remoteFinal=null;
const localShowFinal=showFinal, localRemoteState=applyRemoteState, beforeFinalNavigate=navigate;
function finalRoomRequest(name,target,args={}){
 const call=()=>QB.rpc(name,{p_id:target.id,p_token:target.host_token,...args});
 const result=actionQueue.then(call,call);actionQueue=result.catch(()=>{});return result;
}
function finalStillActive(f){return remoteFinal===f&&room===f.room&&screen==='play'&&modal.open;}
function renderRemoteFinal(){
 const f=remoteFinal;if(!f||!finalStillActive(f))return;
 const final=gameState.game.final,players=gameState.players,wagering=['opening','wagering','starting','error'].includes(f.phase),submitted=new Set(wagering?f.wagered:f.submitted),progress=players.filter(p=>submitted.has(p.slot)).length;
 let controls='';
 if(f.phase==='opening')controls='<p>Opening private point entry on players’ phones…</p>';
 if(f.phase==='error')controls='<p class="final-error" role="status">'+esc(f.error)+'</p><div class="actions"><button class="primary" data-action="final-phone-retry">Retry</button><button class="secondary" data-action="final-phone-skip">Finish without final challenge</button></div>';
 if(['wagering','starting','collecting','locking'].includes(f.phase)){
 const label=wagering?'point amounts locked':'answers submitted';
 controls='<div class="final-progress"><div><strong>'+progress+' / '+players.length+' '+label+'</strong><p>'+(wagering?'Players select earned game points on their phones. The clue stays hidden until everyone locks their amount.':'Players enter their answers on their phones. Answers and point amounts remain private until grading.')+'</p></div><div class="progress"><i style="width:'+100*progress/players.length+'%"></i></div></div><div class="final-roster">'+players.map(p=>'<div class="final-player-status"><strong>'+esc(p.name)+'</strong><span class="final-status '+(submitted.has(p.slot)?'submitted':'waiting')+'">'+(submitted.has(p.slot)?'✓ Locked':'Waiting…')+'</span></div>').join('')+'</div>'+(f.error?'<p class="final-error" role="status">'+esc(f.error)+'</p>':'');
 controls+=wagering?'<button class="primary" data-action="final-phone-begin" '+(progress!==players.length||f.phase==='starting'?'disabled':'')+'>'+(f.phase==='starting'?'Opening clue…':'Reveal final clue')+'</button>':'<button class="primary" data-action="final-phone-reveal" '+(f.phase==='locking'?'disabled':'')+'>'+(f.phase==='locking'?'Locking answers…':'Reveal solution & grade')+'</button>';
 }
 if(f.phase==='grading'){
 const answers=new Map(f.responses.map(a=>[a.slot,a]));
 controls='<div class="answer host-answer"><span class="eyebrow">Correct answer · host only</span>'+esc(final.answer)+'</div><p>Review each response. Correct adds twice the entered points; incorrect subtracts twice the entered points.</p><div class="final-review">'+players.map((p,i)=>{const r=answers.get(p.slot),answer=r?.answer,amount=r?.amount||0,grade=f.grades[i];return '<article class="final-review-card"><h3>'+esc(p.name)+' · '+amount.toLocaleString()+' pts</h3><div class="typed-answer">'+(answer==null?'<span class="muted">No answer submitted</span>':esc(answer))+'</div><div class="actions"><button class="good '+(grade==='correct'?'grade-selected':'')+'" data-action="final-phone-grade" data-index="'+i+'" data-grade="correct" aria-pressed="'+(grade==='correct')+'">✓ Correct +'+(2*amount)+'</button><button class="bad '+(grade==='incorrect'?'grade-selected':'')+'" data-action="final-phone-grade" data-index="'+i+'" data-grade="incorrect" aria-pressed="'+(grade==='incorrect')+'">✕ Incorrect −'+(2*amount)+'</button></div></article>';}).join('')+'</div><button class="primary" data-action="final-phone-finish" '+(players.some((_,i)=>!f.grades[i])?'disabled':'')+'>Finish & view results</button>';
 }
 modal.innerHTML='<div class="dialog-head"><div><div class="eyebrow">Final challenge · Phone answers</div><h2>'+esc(final.category||'Final challenge')+'</h2></div></div>'+(wagering?'':'<div class="clue-body final-clue"><h2>'+esc(final.question)+'</h2></div>')+'<div class="dialog-controls">'+controls+'</div>';
}
async function openRemoteFinal(){
 const f=remoteFinal;if(!f||!finalStillActive(f))return;f.phase='opening';f.error='';renderRemoteFinal();
 try{const state=await finalRoomRequest('final_wager_open',f.room,{p_limits:Object.fromEntries(gameState.players.map(p=>[String(p.slot),Math.max(0,Math.floor(p.score))]))});if(!finalStillActive(f))return;f.room.watch?.accept(state);f.wagered=(f.room.state?.version>=state.version?f.room.state:state).final_wagered||[];f.phase='wagering';renderRemoteFinal();}
 catch(e){if(finalStillActive(f)){f.phase='error';f.error='Could not open point entry: '+e.message+'. Run the v0.7 SQL migration.';renderRemoteFinal();}}
}
showFinal=function(){
 if(!room){localShowFinal();return;}
 remoteFinal={room,phase:'opening',wagered:[],submitted:[],responses:[],grades:{},error:''};
 modal.showModal();renderRemoteFinal();openRemoteFinal();
};
applyRemoteState=function(state){
 localRemoteState(state);
 const f=remoteFinal;if(!f||!finalStillActive(f))return;
 if(state.phase==='final_wager'){f.wagered=state.final_wagered||[];if(f.phase==='wagering'||f.phase==='starting')renderRemoteFinal();}
 if(['final_open','final_closed'].includes(state.phase)){f.submitted=state.final_submitted||[];if(['collecting','locking'].includes(f.phase))renderRemoteFinal();}
};
async function beginRemoteFinal(){
 const f=remoteFinal;if(!f||f.phase!=='wagering'||!finalStillActive(f)||gameState.players.some(p=>!f.wagered.includes(p.slot)))return;
 f.phase='starting';f.error='';renderRemoteFinal();
 try{let state=await finalRoomRequest('final_begin',f.room);if(!finalStillActive(f))return;f.room.watch?.accept(state);f.submitted=(f.room.state?.version>=state.version?f.room.state:state).final_submitted||[];f.phase='collecting';renderRemoteFinal();}
 catch(e){if(finalStillActive(f)){f.phase='wagering';f.error=e.message;renderRemoteFinal();}}
}
async function revealRemoteFinal(){
 const f=remoteFinal;if(!f||f.phase!=='collecting'||!finalStillActive(f))return;
 const missing=gameState.players.filter(p=>!f.submitted.includes(p.slot)).length;
 if(missing&&!confirm(missing+' player'+(missing===1?' has':'s have')+' not submitted yet. Lock and reveal anyway?'))return;
 f.phase='locking';f.error='';renderRemoteFinal();
 try{const result=await finalRoomRequest('final_lock',f.room);if(!finalStillActive(f))return;f.room.watch?.accept(result.state);f.submitted=result.state.final_submitted||[];f.responses=result.responses||[];f.phase='grading';renderRemoteFinal();}
 catch(e){if(finalStillActive(f)){f.phase='collecting';f.error='Could not reveal answers: '+e.message;renderRemoteFinal();}}
}
navigate=function(next){remoteFinal=null;beforeFinalNavigate(next);};
document.addEventListener('click',e=>{
 const btn=e.target.closest('[data-action]');if(!btn||!remoteFinal||!finalStillActive(remoteFinal))return;
 const f=remoteFinal;switch(btn.dataset.action){
 case 'final-phone-retry':if(f.phase==='error')openRemoteFinal();break;
 case 'final-phone-begin':beginRemoteFinal();break;
 case 'final-phone-reveal':revealRemoteFinal();break;
 case 'final-phone-grade':if(f.phase==='grading'&&['correct','incorrect'].includes(btn.dataset.grade)&&gameState.players[Number(btn.dataset.index)]){f.grades[Number(btn.dataset.index)]=btn.dataset.grade;renderRemoteFinal();}break;
 case 'final-phone-finish':if(f.phase==='grading'&&!gameState.finalDone&&gameState.players.every((_,i)=>f.grades[i])){const amounts=new Map(f.responses.map(r=>[r.slot,r.amount]));gameState.players.forEach((p,i)=>{const w=amounts.get(p.slot)||0;p.score+=f.grades[i]==='correct'?2*w:-2*w;});gameState.finalDone=true;results();}break;
 case 'final-phone-skip':if(f.phase==='error'&&confirm('Finish the game without final challenge points?'))results();break;
 }
});
