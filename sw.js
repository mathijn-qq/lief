// Alleen voor voor-mij.html: toont pushmeldingen. Bewaart niets, dus updates van de app komen gewoon door.
addEventListener('install',()=>skipWaiting());
addEventListener('activate',e=>e.waitUntil(clients.claim()));
addEventListener('push',e=>e.waitUntil((async()=>{
  let m={};try{m=e.data.json()}catch{}
  await registration.showNotification(m.title||'Nieuw verzoek',{body:m.message||'',tag:String(m.time||''),icon:'icon-180.png'});
  for(const c of await clients.matchAll({type:'window'}))c.postMessage('nieuw');
})()));
addEventListener('notificationclick',e=>{e.notification.close();e.waitUntil((async()=>{
  const open=(await clients.matchAll({type:'window'})).find(c=>c.url.includes('voor-mij'));
  return open?open.focus():clients.openWindow('voor-mij.html');
})())});
