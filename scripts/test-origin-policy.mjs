import assert from 'node:assert/strict';
import {nativeAppClient, originRefusal, trustedBrowserOrigin} from '../lib/request-origin.ts';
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
// The native app: its calls reach the server without the Origin header it sets, so a write that names itself as the app is judged without one.
const app=(headers)=>new Request(internal,{method:'POST',headers:{'content-type':'application/json','x-khotwa-app':'ios/1.0.0',...headers},body:'{}'});
assert.equal(nativeAppClient(app({})),'ios/1.0.0');
assert.equal(nativeAppClient(new Request(internal,{headers:{'x-khotwa-app':'android/2.10.3'}})),'android/2.10.3');
for (const wrong of ['', 'web/1.0.0', 'ios/', 'ios/abc', 'ios/1.0.0; evil', 'IOS/1.0.0 ', 'ios/1.2.3.4.5']) {
  assert.equal(nativeAppClient(new Request(internal,{headers:wrong?{'x-khotwa-app':wrong}:{}})),null,`not the app: ${JSON.stringify(wrong)}`);
}
assert.equal(originRefusal(app({}),origins),null,'the app, no Origin on the wire: accepted');
assert.equal(originRefusal(app({}),undefined),null,'the app does not need the allowlist when it sends no Origin');
assert.equal(originRefusal(request(internal,undefined,undefined),origins),'no_origin','a request that does not name itself the app still needs an Origin');
assert.equal(originRefusal(new Request(internal,{method:'POST',headers:{'x-khotwa-app':'curl/1.0.0'}}),origins),'no_origin','a made-up client name is not the app');
// What the header does NOT buy: a wrong or null Origin, or a cross-site request, is refused whoever says it is the app.
assert.equal(originRefusal(app({origin:'https://evil.example'}),origins),'origin_not_allowed');
assert.equal(originRefusal(app({origin:'null'}),origins),'bad_origin');
assert.equal(originRefusal(app({'sec-fetch-site':'cross-site'}),origins),'cross_site');
assert.equal(originRefusal(app({origin:'https://khotwa-ksa.com'}),origins),null,'the app sending its Origin still passes');
assert.equal(trustedBrowserOrigin(app({}),origins),true);
// Sign-in and the origin check use one reading of the header.
assert.ok(/nativeAppClient\(request\)/.test(readFileSync(new URL('../lib/standalone-auth.ts',import.meta.url),'utf8')),'sign-in uses the shared reading of the app header');
console.log('Origin-policy tests passed: exact HTTPS allowlist, internal proxy URL, cross-site rejection and prior optional-Origin semantics.');
