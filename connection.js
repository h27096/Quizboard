'use strict';
// A publishable key is meant for use in browsers; all mutations require validated tokens.
const QB_URL='https://xymgxirxovctspsnjxqj.supabase.co';
const QB_KEY='sb_publishable_I4eZuS_fYiOhAQr1ygIN9Q_LdX0wV-0';
const QB = (() => {
 let realtime;
 function client(){if(!realtime&&window.supabase?.createClient)realtime=window.supabase.createClient(QB_URL,QB_KEY,{auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}});return realtime;}
 async function req(path,body){
  const response=await fetch(QB_URL+'/rest/v1/'+path,{method:body===undefined?'GET':'POST',headers:{apikey:QB_KEY,'Content-Type':'application/json'},...(body===undefined?{}:{body:JSON.stringify(body)})});
  const data=await response.json();
  if(!response.ok)throw Error(data.message||'Connection failed ('+response.status+')');
  return data;
 }
 const rpc=(name,args={})=>req('rpc/qb_'+name,args);
 function watch(id,onState,onStatus=()=>{}){
  let stopped=false,channel=null,latest=-1,polling=false,connected=false;
  const accept=state=>{if(!stopped&&state&&Number(state.version)>latest){latest=Number(state.version);onState(state);}};
  async function poll(){if(stopped||polling)return;polling=true;
   try{const list=await req('qb_state?id=eq.'+encodeURIComponent(id)+'&select=*');if(stopped)return;if(list?.[0]){accept(list[0]);onStatus(connected?'Live':'Polling fallback');}else onStatus('Room expired');}
   catch(e){if(!stopped)onStatus('Reconnecting…');}finally{polling=false;}
  }
  function subscribe(){if(stopped||channel)return;const c=client();if(!c)return;
   channel=c.channel('qb-'+id).on('postgres_changes',{event:'UPDATE',schema:'public',table:'qb_state',filter:'id=eq.'+id},p=>accept(p.new)).subscribe(status=>{connected=status==='SUBSCRIBED';onStatus(connected?'Live':'Polling fallback');if(connected)poll();});
  }
  subscribe();poll();const interval=setInterval(()=>{subscribe();poll();},1200);
  return {accept,stop(){stopped=true;clearInterval(interval);if(channel)client()?.removeChannel(channel);}};
 }
 return {rpc,watch};
})();
