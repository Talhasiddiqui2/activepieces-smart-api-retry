import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {retryRequest, retryAfterMs, readLimitedBody} from '../piece/src/lib/retry.ts';

const options = {attempts:3, baseDelayMs:100, maxDelayMs:5000, timeoutMs:1000, maxWaitMs:5000};
function fixture() {
  const delays: number[] = [];
  return {delays, hooks:{sleep:async(ms:number)=>{delays.push(ms);},random:()=>1,now:()=>0}};
}
test('returns first success without delay',async()=>{
  const {hooks,delays}=fixture();
  const r=await retryRequest(async()=>new Response('ok'),options,hooks);
  assert.equal(r.attempts,1); assert.deepEqual(delays,[]);
});
test('retries transient 503 with exponential backoff',async()=>{
  const {hooks,delays}=fixture(); let calls=0;
  const r=await retryRequest(async()=>new Response(null,{status:++calls<3?503:200}),options,hooks);
  assert.equal(r.response.status,200); assert.equal(r.attempts,3);
  assert.deepEqual(delays,[100,200]);
});
test('honors Retry-After seconds for 429',async()=>{
  const {hooks,delays}=fixture(); let calls=0;
  await retryRequest(async()=>++calls===1?new Response(null,{status:429,headers:{'Retry-After':'2'}}):new Response('ok'),options,hooks);
  assert.deepEqual(delays,[2000]);
});
test('parses HTTP-date and ignores invalid header',()=>{
  assert.equal(retryAfterMs('Thu, 01 Jan 1970 00:00:03 GMT',1000),2000);
  assert.equal(retryAfterMs('invalid',0),undefined);
});
test('does not retry permanent 401 or 404',async()=>{
  for (const status of [401,404]) {
    const {hooks,delays}=fixture();
    const r=await retryRequest(async()=>new Response(null,{status}),options,hooks);
    assert.equal(r.attempts,1); assert.deepEqual(delays,[]);
  }
});
test('does not retry earlier than an oversized server delay',async()=>{
  const {hooks,delays}=fixture();
  const r=await retryRequest(async()=>new Response(null,{status:429,headers:{'Retry-After':'60'}}),options,hooks);
  assert.equal(r.attempts,1); assert.deepEqual(delays,[]);
});
test('returns last HTTP failure at attempt limit',async()=>{
  const {hooks}=fixture();
  const r=await retryRequest(async()=>new Response(null,{status:502}),options,hooks);
  assert.equal(r.attempts,3); assert.equal(r.response.status,502);
});
test('retries transient network failure and rejects exhausted network failure',async()=>{
  const {hooks}=fixture(); let calls=0;
  const r=await retryRequest(async()=>{if(++calls===1) throw new TypeError('network');return new Response('ok');},options,hooks);
  assert.equal(r.attempts,2);
  await assert.rejects(retryRequest(async()=>{throw new TypeError('network');},options,hooks),/failed after retry/);
});
test('validates limits before making a request',async()=>{
  await assert.rejects(retryRequest(async()=>{throw new Error('should not call');},{...options,attempts:6}),RangeError);
});
test('limits response body and preserves short responses',async()=>{
  assert.deepEqual(await readLimitedBody(new Response('abcdef'),3),{body:'abc',truncated:true});
  assert.deepEqual(await readLimitedBody(new Response('abc'),3),{body:'abc',truncated:false});
});
test('real HTTP integration: local server recovers from 503',async(t)=>{
  let calls=0;
  const server=createServer((_req,res)=>{res.statusCode=++calls===1?503:200;res.end('recovered');});
  await new Promise<void>(resolve=>server.listen(0,'127.0.0.1',resolve));
  t.after(()=>new Promise<void>((resolve,reject)=>server.close(err=>err?reject(err):resolve())));
  const address=server.address();
  assert.ok(address && typeof address==='object');
  const {hooks}=fixture();
  const r=await retryRequest(signal=>fetch('http://127.0.0.1:'+address.port,{signal}),options,hooks);
  assert.equal(r.attempts,2); assert.equal(await r.response.text(),'recovered');
});
