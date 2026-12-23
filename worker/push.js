// Web Push zonder dependency: versleuteling (RFC 8291) en VAPID-handtekening (RFC 8292).
const te=new TextEncoder();
export const b64=b=>btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
export const unb64=s=>Uint8Array.from(atob(s.replace(/-/g,'+').replace(/_/g,'/')),c=>c.charCodeAt(0));
const join=(...p)=>new Uint8Array(p.flatMap(x=>[...new Uint8Array(x)]));
const EC={name:'ECDH',namedCurve:'P-256'};
const hkdf=async(salt,ikm,info,len)=>crypto.subtle.deriveBits({name:'HKDF',hash:'SHA-256',salt,info},await crypto.subtle.importKey('raw',ikm,'HKDF',false,['deriveBits']),len*8);

// keys en salt zijn alleen in de test vast
export async function encrypt(text,{p256dh,auth},{keys,salt=crypto.getRandomValues(new Uint8Array(16))}={}){
  keys??=await crypto.subtle.generateKey(EC,true,['deriveBits']);
  const ua=unb64(p256dh), as=await crypto.subtle.exportKey('raw',keys.publicKey);
  const secret=await crypto.subtle.deriveBits({name:'ECDH',public:await crypto.subtle.importKey('raw',ua,EC,false,[])},keys.privateKey,256);
  const ikm=await hkdf(unb64(auth),secret,join(te.encode('WebPush: info\0'),ua,as),32);
  const cek=await crypto.subtle.importKey('raw',await hkdf(salt,ikm,te.encode('Content-Encoding: aes128gcm\0'),16),'AES-GCM',false,['encrypt']);
  const iv=await hkdf(salt,ikm,te.encode('Content-Encoding: nonce\0'),12);
  const body=await crypto.subtle.encrypt({name:'AES-GCM',iv},cek,join(te.encode(text),[2]));
  return join(salt,[0,0,16,0,65],as,body);
}

export const publicKey=jwk=>b64(join([4],unb64(jwk.x),unb64(jwk.y)));

export async function vapid(endpoint,jwk,sub){
  const part=o=>b64(te.encode(JSON.stringify(o)));
  const head=part({typ:'JWT',alg:'ES256'})+'.'+part({aud:new URL(endpoint).origin,exp:Math.floor(Date.now()/1000)+12*3600,sub});
  const key=await crypto.subtle.importKey('jwk',{kty:'EC',crv:'P-256',x:jwk.x,y:jwk.y,d:jwk.d},{name:'ECDSA',namedCurve:'P-256'},false,['sign']);
  return `vapid t=${head}.${b64(await crypto.subtle.sign({name:'ECDSA',hash:'SHA-256'},key,te.encode(head)))}, k=${publicKey(jwk)}`;
}
