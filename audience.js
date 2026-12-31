'use strict';
// Private host-to-audience connection. Only an explicitly reduced public snapshot is sent.
let audienceWindow=null,audienceLast='',audienceLastSent=0,audienceConnected=false,audienceFinal=false;
const AUDIENCE_ORIGIN=location.origin==='null'?'*':location.origin;
const baseRenderClue=renderClue,baseShowFinal=showFinal,baseNavigate=navigate;
function audienceIsOpen(){try{return !!audienceWindow&&!audienceWindow.closed;}catch{return false;}}
function audienceSnapshot(){
 if(screen==='lobby'&&room)return {view:'lobby',title:setupGame?.title||'QuizBoard',code:room.code,players:room.players.map(p=>({name:p.nickname})),joinUrl:new URL('buzzer.html?room='+encodeURIComponent(room.code),location.href).href};
 if((screen==='play'||screen==='results')&&gameState){
  const {game,players,round}=gameState;
  const board={title:game.title,round:round+1,roundCount:game.rounds.length,players:players.map(p=>({name:p.name,score:p.score})),categories:game.rounds[round].categories.map((cat,c)=>({name:cat.name||'Category',tiles:cat.clues.map((cl,r)=>({value:(r+1)*100*(round+1),used:gameState.used.has(clueKey(c,r)),available:ready(cl)}))}))};
  if(screen==='results')return {view:'results',title:board.title,players:board.players.sort((a,b)=>b.score-a.score)};
  if(audienceFinal&&modal.open)return {view:'clue',...board,category:game.final.category||'Final challenge',question:game.final.question,value:500,phase:'final',finalMode:room?'phone':'paper',finalLocked:typeof remoteFinal!=='undefined'&&remoteFinal?.phase==='grading',winner:null};
  if(active&&modal.open)return {view:'clue',...board,category:active.category,question:active.question,value:active.value,bonus:active.bonus,phase:active.phase,seconds:active.seconds,winner:active.winner===null?null:players[active.winner]?.name};
  return {view:'board',...board};
 }
 return {view:'waiting',title:'QuizBoard'};
}
function publishAudience(force=false){
 if(!audienceIsOpen()){
  if(audienceWindow){audienceWindow=null;audienceConnected=false;audienceLast='';updateAudienceButton();if(active&&modal.open)renderClue();}
  return;
 }
 // Never send full game objects, answer fields, host tokens, or player tokens.
 const data=audienceSnapshot(),serialized=JSON.stringify(data),now=Date.now();
 if(force||serialized!==audienceLast||now-audienceLastSent>2500){try{audienceWindow.postMessage({type:'QB_AUDIENCE_STATE',data},AUDIENCE_ORIGIN);audienceLast=serialized;audienceLastSent=now;}catch{}}
}
function updateAudienceButton(){const el=document.getElementById('audience-toggle');if(el){el.textContent=audienceIsOpen()?(audienceConnected?'Display connected':'Display open'):'Audience display';el.setAttribute('aria-pressed',String(audienceIsOpen()));}}
function openAudience(){
 if(audienceIsOpen()){audienceWindow.focus();publishAudience(true);return;}
 const url=new URL('display.html',location.href);
 audienceWindow=window.open(url.href,'quizboard-audience-'+uid(),'popup,width=1280,height=720');
 if(!audienceWindow){toast('Allow pop-ups for QuizBoard, then try again.');return;}
 audienceConnected=false;audienceLast='';updateAudienceButton();publishAudience(true);if(active&&modal.open)renderClue();
}
window.addEventListener('message',e=>{
 if(!audienceIsOpen()||e.source!==audienceWindow||(AUDIENCE_ORIGIN!=='*'&&e.origin!==AUDIENCE_ORIGIN))return;
 if(e.data?.type==='QB_AUDIENCE_READY'){audienceConnected=true;updateAudienceButton();publishAudience(true);}
});
document.addEventListener('click',e=>{if(e.target.closest('[data-action="audience"]'))openAudience();});
renderClue=function(){
 baseRenderClue();
 if(audienceIsOpen()&&active&&!active.revealed){
  const wrap=modal.querySelector('.dialog-controls');
  if(wrap)wrap.insertAdjacentHTML('afterbegin','<div class="answer host-answer"><span class="eyebrow">Host only · hidden from display</span><strong>Answer:</strong> '+esc(active.answer)+'</div>');
 }
 publishAudience();
};
showFinal=function(){
 audienceFinal=true;baseShowFinal();
 if(audienceIsOpen()&&!room){const wrap=modal.querySelector('.dialog-controls');if(wrap)wrap.insertAdjacentHTML('afterbegin','<div class="answer host-answer"><span class="eyebrow">Host only · hidden from display</span><strong>Answer:</strong> '+esc(gameState.game.final.answer)+'</div>');}
 publishAudience(true);
};
navigate=function(next){audienceFinal=false;baseNavigate(next);publishAudience(true);};
setInterval(()=>publishAudience(),150);
window.addEventListener('beforeunload',()=>{try{if(audienceIsOpen())audienceWindow.postMessage({type:'QB_AUDIENCE_CLOSED'},AUDIENCE_ORIGIN);}catch{}});
