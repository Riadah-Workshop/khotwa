import assert from 'node:assert/strict';
import {originRefusal, trustedBrowserOrigin} from '../lib/request-origin.ts';
const origins='https://khotwa-ksa.com,https://www.khotwa-ksa.com';
const request=(url,origin,fetchSite)=>new Request(url,{method:'POST',headers:{...(origin?{origin}:{}),...(fetchSite?{'sec-fetch-site':fetchSite}:{})}});
const internal='http://127.0.0.1:3000/api/data';
assert.equal(trustedBrowserOrigin(request(internal,'https://khotwa-ksa.com','same-site'),origins),true);
assert.equal(trustedBrowserOrigin(request(internal,'https://www.khotwa-ksa.com','same-site'),origins),true);
assert.equal(trustedBrowserOrigin(request('https://khotwa-ksa.com/api/data','https://khotwa-ksa.com','same-origin'),undefined),true);
assert.equal(trustedBrowserOrigin(request(internal,'https://evil.example','same-site'),origins),false);
assert.equal(trustedBrowserOrigin(request(internal,'https://sub.khotwa-ksa.com','same-site'),origins),false);
assert.equal(trustedBrowserOrigin(request(internal,'https://khotwa-ksa.com.evil.example','same-site'),origins),false);
assert.equal(trustedBrowserOrigin(request(internal,'https://khotwa-ksa.com/path','same-site'),origins),false);
assert.equal(trustedBrowserOrigin(request(internal,'null','same-site'),origins),false);
assert.equal(trustedBrowserOrigin(request(internal,'http://khotwa-ksa.com','same-site'),origins),false);
assert.equal(trustedBrowserOrigin(request(internal,'https://khotwa-ksa.com','cross-site'),origins),false);
assert.equal(trustedBrowserOrigin(request(internal,undefined,'same-origin'),origins),false);
assert.equal(trustedBrowserOrigin(request(internal,undefined,'same-origin'),origins,true),true);
assert.equal(trustedBrowserOrigin(request(internal,undefined,'cross-site'),origins,true),false);
assert.equal(trustedBrowserOrigin(request(internal,'https://khotwa-ksa.com','same-site'),'https://other.example'),false);
// The reason a request is refused (used in logs and in the leave route's answer) and the rule itself never disagree.
const matrix=[
  [internal,'https://khotwa-ksa.com','same-site',origins,false],
  [internal,'https://evil.example','same-site',origins,false],
  [internal,'https://khotwa-ksa.com','cross-site',origins,false],
  [internal,undefined,'same-origin',origins,false],
  [internal,undefined,'same-origin',origins,true],
  [internal,'null','same-site',origins,false],
  [internal,'https://khotwa-ksa.com',undefined,undefined,false],
  [internal,'https://khotwa-ksa.com',undefined,'https://khotwa-ksa.com/',false],
  ['https://khotwa-ksa.com/api/data','https://khotwa-ksa.com',undefined,undefined,false],
];
for(const [url,origin,site,list,missing] of matrix){
  const req=request(url,origin,site);
  assert.equal(originRefusal(req,list,missing)===null,trustedBrowserOrigin(req,list,missing));
}
assert.equal(originRefusal(request(internal,'https://khotwa-ksa.com','same-site'),origins),null);
assert.equal(originRefusal(request(internal,'https://khotwa-ksa.com','cross-site'),origins),'cross_site');
assert.equal(originRefusal(request(internal,undefined,'same-origin'),origins),'no_origin');
assert.equal(originRefusal(request(internal,undefined,'same-origin'),origins,true),null);
assert.equal(originRefusal(request(internal,'null','same-site'),origins),'bad_origin');
assert.equal(originRefusal(request(internal,'https://evil.example','same-site'),origins),'origin_not_allowed');
assert.equal(originRefusal(request(internal,'https://khotwa-ksa.com',undefined),undefined),'origin_not_allowed');
assert.equal(originRefusal(request(internal,'https://khotwa-ksa.com',undefined),'https://khotwa-ksa.com/'),'origin_not_allowed');
// What the iOS app sends (Origin from its host, JSON, no Sec-Fetch headers) passes with the shipped default list.
assert.equal(originRefusal(new Request(internal,{method:'POST',headers:{origin:'https://khotwa-ksa.com','content-type':'application/json','x-khotwa-app':'ios/1.0.0'}}),origins),null);
// The leave route says why it refused, and nothing else about its rule changed.
import {readFileSync} from 'node:fs';
const leave=readFileSync(new URL('../app/api/parent/leave/route.ts',import.meta.url),'utf8');
assert.ok(/originRefusal\(request, env\.KHOTWA_PUBLIC_ORIGINS\)/.test(leave)&&/content_type/.test(leave)&&/status|, 403\)/.test(leave),'the leave route reports the reason for an origin refusal');
assert.ok(!/trustedBrowserOrigin/.test(leave),'the leave route uses originRefusal, not a second copy of the rule');
console.log('Origin-policy tests passed: exact HTTPS allowlist, internal proxy URL, cross-site rejection and prior optional-Origin semantics.');
