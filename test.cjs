const test=require('node:test')
const assert=require('node:assert/strict')
const fs=require('node:fs')
const path=require('node:path')
const {execFileSync}=require('node:child_process')
const {once}=require('node:events')
const dir=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'shop-test-'))
process.env.SHOP_DATA=dir
process.env.SHOP_PORT=String(22000+process.pid%20000)
const url='http://127.0.0.1:'+process.env.SHOP_PORT
const password=crypto.randomUUID()
const seed={name:'测试水果',active:true,custom:true,cat:4,code:'fruit',barcodes:'fruit',spec:'',cents:200,grams:300}
fs.writeFileSync(path.join(dir,'商品修改.json'),JSON.stringify({fruit:seed}))
fs.writeFileSync(path.join(dir,'订单.json'),JSON.stringify([{id:1,key:crypto.randomUUID(),time:1,total:200,step:1,items:[{...seed,qty:1}],refunded:50,refunds:[{amount:50,time:2}]}]))
delete process.env.SHOP_LAN_IP
const server=require('./shop.cjs')
let cookie=''
async function request(route,data,status=200,session=cookie){
 const r=await fetch(url+'/api/v1/'+route,{headers:{origin:url,cookie:session,'Content-Type':'application/json'},method:data?'POST':'GET',body:JSON.stringify(data)})
 const text=await r.text()
 assert.equal(r.status,status,route+' '+text.slice(0,80))
 if(r.headers.has('set-cookie'))cookie=r.headers.get('set-cookie').split(';')[0]
 if(r.ok)return JSON.parse(text)
}
test('隔离店铺',async t=>{
 t.after(()=>server.close())
 if(!server.listening)await once(server,'listening')
 await t.test('店主权限、初始设置与跨站拒绝',async()=>{
  for(const route of ['orders','products','save','create','advance','refund'])await request(route,{},401)
  assert.equal((await fetch(url+'/orders')).status,404)
  assert.equal((await fetch(url+'/api/v1/setup',{method:'POST'})).status,403)
  await request('setup',{password:'abc'},400)
  await request('setup',{password})
  await request('setup',{password},409)
  const old=cookie
  await request('logout',{})
  await request('orders',undefined,401,old)
  await request('login',{password:password+'x'},401)
  await request('login',{password})
 })
 await t.test('旧订单和退款迁移、称重价格及并发修改',async()=>{
  const [o]=await request('orders')
  assert.equal(o.refunds[0].amount,50)
  assert.equal(o.items[0].grams,300)
  const {version}=await request('products')
  const edit={version,code:'fruit',active:true,grams:500,cents:350}
  await request('save',{...edit,grams:-1},400)
  await request('save',edit)
  await request('save',edit,409)
  assert.equal((await request('changes')).fruit.grams,500)
 })
 const cart={key:crypto.randomUUID(),lines:[{code:'fruit',qty:2,cents:350,grams:500}]}
 await t.test('旧价拒绝、并发下单去重和订单快照',async()=>{
  for(const change of [{cents:200},{grams:300},{qty:-1}])await request('checkout',{...cart,lines:[{...cart.lines[0],...change}]},change.qty?400:409)
  const results=await Promise.all([1,2,3].map(()=>request('checkout',cart,200,'')))
  assert.deepEqual(results.map(o=>o.id),[2,2,2])
  await request('checkout',{...cart,lines:[{...cart.lines[0],qty:1}]},409)
  const o=(await request('orders'))[1]
  assert.equal(o.total,700)
  assert.equal(o.items[0].grams,500)
 })
 await t.test('状态推进、过期请求与退款上限',async()=>{
  const action={id:2,step:0,refunded:0}
  for(let step=0;step<3;step++)await request('advance',{...action,step})
  await request('advance',action,409)
  action.step=3
  await request('advance',action,409)
  await request('refund',{...action,amount:701},400)
  await request('refund',{...action,amount:200})
  await request('refund',{...action,amount:200},409)
  await request('refund',{...action,refunded:200,amount:500})
  assert.equal((await request('orders'))[1].refunded,700)
 })
 await t.test('新增、图片入库、重复条码、下架',async()=>{
  const {version}=await request('products')
  const bytes=Buffer.alloc(150)
  bytes.writeUInt16BE(0xffd8);bytes.writeUInt16BE(0xffd9,148)
  const data={...seed,code:'extra',group:0,version}
  await request('create',{...data,photo:'bad'},400)
  const saved=await request('create',{...data,photo:'data:image/jpeg;base64,'+bytes.toString('base64')})
  assert.equal((await fetch(url+'/'+saved.entry.image)).status,200)
  await request('create',{...data,version:saved.version},409)
  await request('save',{...data,active:false,version:saved.version})
  await request('checkout',{key:crypto.randomUUID(),lines:[{code:'extra',qty:1,cents:200,grams:300}]},409)
 })
 await t.test('在线备份、隔离恢复和二次打开',()=>{
  const cmd=(...args)=>execFileSync(process.execPath,['backup.cjs',...args],{encoding:'utf8'}).trim()
  const target=path.join(dir,'restored')
  cmd('restore',cmd('backup'),target)
  const restored=require('./store.cjs')(target,[])
  assert.equal(restored.orders().length,2)
  assert.equal(restored.orders()[1].refunds.length,2)
  assert.equal(restored.get('SELECT count(*) n FROM photos').n,1)
  assert.equal(restored.get('SELECT cents FROM products WHERE code=?','fruit').cents,350)
  assert.throws(()=>restored.transaction(()=>{restored.run('DELETE FROM photos');restored.run('UPDATE orders SET refunded=-1')}))
  assert.equal(restored.get('SELECT count(*) n FROM photos').n,1)
  restored.db.close()
 })
 await t.test('局域网下单及后台隔离',async t=>{
  const guest=server.createGuestServer()
  guest.listen(0,'127.0.0.1')
  await once(guest,'listening')
  t.after(()=>guest.close())
  const origin='http://127.0.0.1:'+guest.address().port
  const send=(route,source=origin)=>fetch(origin+'/api/v1/'+route,{
   method:'POST',headers:{origin:source,cookie,'Content-Type':'application/json'},body:JSON.stringify(cart)
  })
  for(const route of ['/','/api/v1/changes'])assert.equal((await fetch(origin+route)).status,200)
  for(const route of ['/admin','/api/v1/orders','/api/v1/products','/api/v1/%6frders'])
   assert.equal((await fetch(origin+route,{headers:{cookie}})).status,403)
  for(const route of ['setup','login','save','create','refund','advance','logout'])assert.equal((await send(route)).status,403)
  assert.equal((await send('checkout',url)).status,403)
  cart.key=crypto.randomUUID()
  assert.deepEqual(await (await send('checkout')).json(),{id:3})
  assert.equal((await request('orders')).length,3)
 })
})
