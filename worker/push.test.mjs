// node worker/push.test.mjs — voorbeeld uit RFC 8291, bijlage A, plus controle van de VAPID-handtekening
import assert from 'node:assert/strict';
import {encrypt,vapid,publicKey,b64,unb64} from './push.js';
const EC={name:'ECDH',namedCurve:'P-256'};
const header='DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8';
const pub=unb64(header).slice(21), jwk={kty:'EC',crv:'P-256',x:b64(pub.slice(1,33)),y:b64(pub.slice(33)),d:'yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw'};
const keys={publicKey:await crypto.subtle.importKey('raw',pub,EC,true,[]),privateKey:await crypto.subtle.importKey('jwk',jwk,EC,false,['deriveBits'])};
const out=await encrypt('When I grow up, I want to be a watermelon',{p256dh:'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4',auth:'BTBZMqHH6r4Tts7J_aSIgg'},{keys,salt:unb64('DGv6ra1nlYgDCS1FRnbzlw')});
assert.equal(b64(out.slice(0,86)),header);
assert.equal(b64(out.slice(86)),'8pfeW0KbunFT06SuDKoJH9Ql87S1QUrdirN6GcG7sFz1y1sqLgVi1VhjVkHsUoEsbI_0LpXMuGvnzQ');
const [,t,k]=(await vapid('https://web.push.apple.com/abc',jwk,'https://example.com')).match(/^vapid t=(.+), k=(.+)$/);
const [h,p,s]=t.split('.');
assert.equal(k,publicKey(jwk));
assert.equal(JSON.parse(new TextDecoder().decode(unb64(p))).aud,'https://web.push.apple.com');
assert.ok(await crypto.subtle.verify({name:'ECDSA',hash:'SHA-256'},await crypto.subtle.importKey('raw',unb64(k),{name:'ECDSA',namedCurve:'P-256'},false,['verify']),unb64(s),new TextEncoder().encode(h+'.'+p)));
console.log('push: ok');
