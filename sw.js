// Toont pushmeldingen, voor haar app en voor voor-mij.html. Bewaart niets, dus updates van de app komen gewoon door.
addEventListener('install',()=>skipWaiting());
addEventListener('activate',e=>e.waitUntil(clients.claim()));
addEventListener('push',e=>e.waitUntil((async()=>{
  let m={};try{m=e.data.json()}catch{}
  await registration.showNotification(m.title||'Nieuw verzoek',{body:m.message||'',tag:String(m.time||''),data:m.url||'voor-mij.html',icon:'icon-180.png'});
  for(const c of await clients.matchAll({type:'window'}))c.postMessage('nieuw');
})()));
addEventListener('notificationclick',e=>{e.notification.close();e.waitUntil((async()=>{
  const to=new URL(e.notification.data,registration.scope), path=u=>new URL(u).pathname.replace(/index\.html$/,'');
  const open=(await clients.matchAll({type:'window',includeUncontrolled:true})).find(c=>path(c.url)===path(to));
  return open?open.focus():clients.openWindow(to);
})())});
