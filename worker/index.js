// Tussenstation: de app stuurt een verzoek, Mathijn krijgt het als pushmelding op zijn telefoon en via een WebSocket op zijn laptop.
// Secrets: APP_KEY (haar telefoon), ME_KEY (zijn telefoon en laptop), REPLY_KEY (in het antwoordadres), VAPID (sleutelpaar als JWK).
import {DurableObject} from 'cloudflare:workers';
import {encrypt,vapid,publicKey} from './push.js';

const PER_HOUR=60, KEEP=30, SITE='https://mathijn-qq.github.io/lief/';
const PUSH_HOSTS=/^https:\/\/(web\.push\.apple\.com|fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com)\//;
const CORS={'access-control-allow-origin':'*','access-control-allow-headers':'authorization,content-type','access-control-allow-methods':'GET,POST','access-control-max-age':'86400'};
const json=(data,status=200)=>Response.json(data,{status,headers:CORS});
const str=(v,max)=>typeof v==='string'?v.slice(0,max):'';

export class Store extends DurableObject {
  constructor(ctx,env){super(ctx,env);ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping','pong'))}
  get(k,d){return this.ctx.storage.get(k).then(v=>v??d)}

  // bewaart het bericht, stuurt het door en geeft terug hoeveel telefoons het aannamen
  async deliver(msg){
    const now=Date.now(), inbox=await this.get('inbox',[]);
    if(inbox.filter(m=>now-m.time<3600e3).length>=PER_HOUR)return {limited:true};
    msg.time=Math.max(now,(inbox.at(-1)?.time||0)+1);
    await this.ctx.storage.put('inbox',[...inbox,msg].slice(-PER_HOUR));
    for(const ws of this.ctx.getWebSockets())try{ws.send(JSON.stringify(msg))}catch{}
    const status=await this.pushAll('subs',{title:msg.title,message:msg.message,time:msg.time});
    return {time:msg.time,phones:status.filter(s=>s>=200&&s<300).length,status};
  }
  // list: 'subs' = zijn telefoon, 'haar' = haar telefoon; opgezegde aanmeldingen gaan eruit
  async pushAll(list,msg){
    const subs=await this.get(list,[]), text=JSON.stringify(msg);
    const status=await Promise.all(subs.map(s=>this.push(s,text).catch(()=>0)));
    const gone=subs.filter((_,i)=>[404,410].includes(status[i])).map(s=>s.endpoint);
    if(gone.length)await this.ctx.storage.put(list,(await this.get(list,[])).filter(s=>!gone.includes(s.endpoint)));
    return status;
  }
  async push(s,text){
    const r=await fetch(s.endpoint,{method:'POST',signal:AbortSignal.timeout(8000),body:await encrypt(text,s.keys),
      headers:{authorization:await vapid(s.endpoint,JSON.parse(this.env.VAPID),SITE),'content-encoding':'aes128gcm','content-type':'application/octet-stream',ttl:'14400',urgency:'high'}});
    if(!r.ok)console.error('push',r.status,(await r.text()).slice(0,200));
    return r.status;
  }
  async subscribe(s,list){
    const rest=(await this.get(list,[])).filter(x=>x.endpoint!==s.endpoint);
    await this.ctx.storage.put(list,[...rest,s].slice(-3));
  }
  async inbox(since=0){return (await this.get('inbox',[])).filter(m=>m.time>since).slice(-KEEP)}
  async setReply(text){
    const time=Date.now();
    await this.ctx.storage.put('reply',{text,time});
    await this.pushAll('haar',{title:text+'!',message:'Je hulptroep is onderweg.',time,url:'./'});
  }
  getReply(){return this.get('reply',null)}
  async fetch(req){
    const [client,server]=Object.values(new WebSocketPair());
    this.ctx.acceptWebSocket(server);
    for(const m of await this.inbox(Number(new URL(req.url).searchParams.get('since'))||Date.now()))server.send(JSON.stringify(m));
    return new Response(null,{status:101,webSocket:client});
  }
}

export default {async fetch(req,env){
  if(req.method==='OPTIONS')return new Response(null,{status:204,headers:CORS});
  const url=new URL(req.url), route=req.method+' '+url.pathname, auth=req.headers.get('authorization');
  const store=env.STORE.get(env.STORE.idFromName('main'));
  const is=k=>!!env[k]&&auth==='Bearer '+env[k];
  const body=async()=>{try{return await req.json()||{}}catch{return {}}};

  if(env.REPLY_KEY&&route==='POST /reply/'+env.REPLY_KEY){
    await store.setReply((await req.text()).slice(0,100)||'Komt eraan');
    return json({ok:true});
  }
  if(route==='POST /subscribe'&&(is('APP_KEY')||is('ME_KEY'))){
    const {endpoint,keys}=await body();
    if(!PUSH_HOSTS.test(endpoint)||!str(keys?.p256dh,200)||!str(keys?.auth,100))return json({error:'onbekende pushdienst'},400);
    await store.subscribe({endpoint,keys:{p256dh:keys.p256dh,auth:keys.auth}},is('ME_KEY')?'subs':'haar');
    return json({ok:true});
  }
  if(is('APP_KEY')){
    if(route==='GET /vapid')return json({vapid:publicKey(JSON.parse(env.VAPID))});
    if(route==='GET /reply'){
      const r=await store.getReply();
      return json(r&&r.time>Number(url.searchParams.get('since'))?r:{text:null});
    }
    if(route==='POST /send'){
      const m=await body(), title=str(m.title,200);
      if(!title)return json({error:'titel ontbreekt'},400);
      const r=await store.deliver({title,message:str(m.message,500),priority:[1,2,3,4,5].includes(m.priority)?m.priority:3,
        gif:/^https:\/\/[\w-]+\.giphy\.com\//.test(m.attach)?m.attach:'',reply:m.reply?`${url.origin}/reply/${env.REPLY_KEY}`:''});
      if(r.limited)return json({error:'te veel berichten'},429);
      return r.phones?json({time:r.time}):json({error:'telefoon niet bereikt'},502);
    }
  }
  if(is('ME_KEY')){
    if(route==='GET /inbox')return json({messages:await store.inbox(Date.now()-86400e3),vapid:publicKey(JSON.parse(env.VAPID))});
    if(route==='POST /test')return json(await store.deliver({title:'Testmelding',message:'Het werkt. Zo ziet een verzoek eruit.',priority:3,gif:'',reply:''}));
    if(route==='GET /ws'&&req.headers.get('upgrade')==='websocket')return store.fetch(req);
  }
  const known=is('APP_KEY')||is('ME_KEY');
  return json({error:known?'onbekend':'sleutel klopt niet'},known?404:401);
}};
