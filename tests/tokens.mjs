import assert from 'node:assert/strict'
import {probe} from '../lib/ink/tokens.mjs'

const height=64643544
const word = x => BigInt(x).toString(16).padStart(64,'0')
const token=n=>'0x'+word(n).slice(-40)
const str=s=>Buffer.from(s).toString('hex').padEnd(64,'0')
const dyn=s=>word(32)+word(Buffer.byteLength(s))+str(s)
const erc=[word(2n**255n),word(0),word(1),null,null,null,word(18),dyn('InkSift'),str('SAMPLE')]
function result(rows, block=height){
  const data=[...rows.flat(),word(block)]
  let offsets='',body=''
  for(const d of data){
    offsets+=word(data.length*32+body.length/2)
    body+=word(d!==null)+word(64)+word((d||'').length/2)+(d||'')
  }
  return '0x'+word(32)+word(data.length)+offsets+body
}
const patch=(pos,val)=>erc.map((v,i)=>i===pos?val:v)
const set=[erc,patch(2,null),patch(3,word(1)),patch(4,word(1)),patch(5,word(0)),patch(0,''),patch(1,word(0)+word(10)),[...erc.slice(0,6),null,null,null],patch(8,dyn('T\u202eK\u200cN'))]
let calls=0
const addresses=set.map((_,i)=>token(i+10))
const values=await probe([...addresses,addresses[0].toUpperCase()],height,async (method,[call,tag])=>{
  calls++
  assert.equal(method,'eth_call')
  assert.equal(tag,'0x'+height.toString(16))
  assert.ok(call.data.startsWith('0x82ad56cb'))
  assert.equal(Number('0x'+call.data.slice(74,138)),set.length*9+1)
  return result(set)
})
assert.equal(calls,1)
assert.deepEqual([...values.keys()],[token(10),token(17),token(18)])
assert.deepEqual(values.get(token(10)),{name:'InkSift',symbol:'SAMPLE',supply:(2n**255n).toString(),decimals:18})
assert.deepEqual(values.get(token(17)),{name:'Unnamed token',symbol:'—',decimals:null,supply:(2n**255n).toString()})
assert.equal(values.get(token(18)).symbol,'TKN')
for (const message of ['HTTP 429','connection closed','timeout','upstream 502']){
  let retries=0
  await assert.rejects(()=>probe(addresses,height,async()=>{retries++;throw Error(message)}))
  assert.equal(retries,1)
}
let bad=0
const split=await probe(addresses.slice(0,2),height,async()=>{
  if(++bad<=2)throw Error('out of gas')
  return result([erc])
})
assert.deepEqual([...split.keys()],[token(11)])
assert.equal(bad,3)
let oversized=0
const small=await probe(addresses.slice(0,2),height,async()=>++oversized<3?'0x'+'ab'.repeat(262144):result([erc]))
assert.deepEqual([...small.keys()],[token(11)])
const parsed=await probe(addresses.slice(0,2),height,async()=>++bad===4?'0x00':result([erc]))
assert.deepEqual([...parsed.keys()],[token(10),token(11)])
await assert.rejects(()=>probe([token(1)],height,async()=>result([erc],height-1)),/different block/)
await assert.rejects(()=>probe([token(1)],height,async()=>null),/Malformed/)
assert.deepEqual(await probe([],height,()=>assert.fail()),new Map())
console.log('PASS token filtering, ERC165, metadata and legacy strings, integer precision, gas isolation, decoding failures, provider errors and block pinning')
