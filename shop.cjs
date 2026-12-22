const fs=require('node:fs')
const http=require('node:http')
const vm=require('node:vm')
const path=require('node:path')
const crypto=require('node:crypto')
process.chdir(__dirname)
const port=Number(process.env.SHOP_PORT||8787)
const host='127.0.0.1:'+port
const dataDir=process.env.SHOP_DATA||'店铺数据'
fs.mkdirSync(dataDir,{recursive:true})
const read=f=>fs.readFileSync(f,'utf8')
const preview=read('点单预览.html')
const catalog=JSON.parse(preview.split('<script>const [cats,items]=')[1].split('\n')[0])
let page
vm.runInNewContext(read('miniapp/order.js'),{require:()=>catalog,Page(x){page=x}})
page.setData=d=>Object.assign(page.data,d)
page.onLoad()
const products=page.matches.map(({cat,name,spec,code,barcodes,cents,image,reference})=>({cat,name,spec,code,barcodes,cents,image,reference}))
const store=require('./store.cjs')(dataDir,products)
const auth=require('./auth.cjs')(store,port)
const loginPage=read('登录.html')
const changes=store.changes()
const files=new Set(products.map(x=>x.image).filter(Boolean))
const barcodes=new Set(products.flatMap(p=>p.barcodes.split(' ')))
const version=()=>crypto.createHash('sha256').update(JSON.stringify(changes)).digest('hex')
const admin=read('老板端.html').replace('</html>',()=>'<script>'+read('订单管理.js')+'</script></html>')
function processOrder(route,input){
  const fail=(status,message)=>{throw Object.assign(Error(message),{status})}
  if(route==='/checkout'){
    const {key,lines}=input
    if(typeof key!=='string'||!/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(key)||!Array.isArray(lines)||!lines.length)return fail(400,'订单无效')
    const prior=store.get('SELECT id FROM orders WHERE key=?',key)
    if(prior){
      const same=store.all('SELECT code,qty,cents,grams FROM lines WHERE orderId=? ORDER BY rowid',prior.id)
      if(same.length!==lines.length||same.some((i,n)=>Object.keys(i).some(k=>i[k]!==lines[n]?.[k])))return fail(409,'重复订单号的商品信息不一致')
      return prior
    }
    const items=[],seen=new Set()
    let total=0
    for(const line of lines){
      const {code,qty,cents,grams}=line||{}
      if(typeof code!=='string'||!Number.isInteger(qty)||qty<1||qty>9999||seen.has(code))return fail(400,'商品数量无效')
      seen.add(code)
      const item=store.get('SELECT name,cents,grams,active,json_extract(details,\'$.spec\') AS spec FROM products WHERE code=?',code)
      if(!item?.name||!item.active||!item.cents||item.cents!==cents||(item.grams||0)!==grams)return fail(409,'商品已变动，请核对后重新提交')
      items.push({code,qty,cents,grams,name:item.name,spec:item.spec})
      total+=qty*cents
    }
    if(!Number.isSafeInteger(total))return fail(400,'订单金额过大')
    const id=store.insertOrder({key,items,total,time:Date.now(),step:0,refunded:0,refunds:[]})
    return {id}
  }
  const {id,step,refunded,amount}=input
  const order=Number.isSafeInteger(id)&&store.get('SELECT * FROM orders WHERE id=?',id)
  if(!order||order.step!==step||order.refunded!==refunded||refunded===order.total)return fail(409,'订单已变动，请刷新后核对')
  if(route==='/refund'){
    if(!Number.isSafeInteger(amount)||amount<1||amount>order.total-refunded)return fail(400,'退款金额超出可退范围')
    store.run('INSERT INTO refunds(orderId,amount,time) VALUES(?,?,?)',id,amount,Date.now())
    store.run('UPDATE orders SET refunded=refunded+? WHERE id=?',amount,id)
  }else{
    if(step>=3)return fail(409,'订单已完成')
    store.run('UPDATE orders SET step=step+1 WHERE id=?',id)
  }
  return {ok:true}
}
const sync=read('顾客同步.js')
const lan=process.env.SHOP_LAN_IP
if(lan){
  const addresses=Object.values(require('node:os').networkInterfaces()).flat()
  if(!addresses.some(i=>!i.internal&&i.address===lan)||!/^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(lan))
    throw Error('SHOP_LAN_IP 必须是本机的局域网 IPv4 地址')
}
function listener(guest){
 return http.createServer(async(req,res)=>{
  const reply=(status,type,data)=>{res.writeHead(status,{'Content-Type':type,'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','X-Frame-Options':'DENY'});res.end(data)}
  const json=x=>reply(200,'application/json',JSON.stringify(x))
  const error=(n,msg)=>reply(n,'text/plain;charset=utf-8',msg)
  const authority=guest?req.socket.localAddress+':'+req.socket.localPort:host
  if(req.headers.host!==authority || req.headers.origin && req.headers.origin!=='http://'+authority)return error(403,'请求来源不正确')
  try{
    const url=decodeURIComponent(req.url.split('?')[0])
    if(guest){
      const readable=url==='/'||url==='/api/v1/changes'||files.has(url.slice(1))||/^\/uploads\/[a-f0-9]{64}\.jpg$/.test(url)
      if(!(req.method==='GET'&&readable)&&!(req.method==='POST'&&url==='/api/v1/checkout'))return error(403,'局域网仅开放顾客点单')
    }
    const api=url.startsWith('/api/v1/')
    const route=api?url.slice('/api/v1'.length):url
    const token=auth.check(req)
    if(!api&&!['/','/admin','/health','/alert.mp3'].includes(route)&&!url.startsWith('/uploads/')&&!files.has(url.slice(1)))return error(404,'未找到')
    if(api&&!['/changes','/checkout','/login','/setup'].includes(route)&&!token)return error(401,'请登录店主账号')
    if(req.method==='GET'){
      if(route==='/')return reply(200,'text/html;charset=utf-8',preview.replace('</html>',()=>'<script>'+sync.replace('INITIAL_STATE',()=>JSON.stringify(changes).replace(/</g,'\\u003c'))+'</script></html>'))
      if(route==='/health')return json({ready:true})
      if(route==='/admin')return reply(200,'text/html;charset=utf-8',token?admin:loginPage.replace('FIRST_SETUP',String(!auth.owner())))
      if(route==='/alert.mp3')return reply(200,'audio/mpeg',fs.readFileSync('来单提示.mp3'))
      if(route==='/orders')return json(store.orders())
      if(route==='/changes')return json(changes)
      if(route==='/products')return json({categories:catalog[0],groups:page.data.groups,version:version(),products:[
        ...Object.values(changes).filter(x=>x.custom).reverse(),
        ...products.map(p=>({...p,active:true,...changes[p.code]}))
      ]})
      const file=route.slice(1)
      const upload=/^uploads\/[a-f0-9]{64}\.jpg$/.test(file)
      if(upload){
        const photo=store.get('SELECT bytes FROM photos WHERE id=?',path.basename(file))
        return photo?reply(200,'image/jpeg',photo.bytes):error(404,'图片不存在')
      }
      if(files.has(file)){
        const type={'.png':'image/png','.webp':'image/webp','.gif':'image/gif'}[path.extname(file).toLowerCase()]||'image/jpeg'
        return reply(200,type,fs.readFileSync(file))
      }
    }
    if(!api||!['/login','/logout','/setup','/save','/create','/checkout','/advance','/refund'].includes(route)||req.method!=='POST')return error(404,'未找到')
    if(req.headers.origin!=='http://'+authority||req.headers['content-type']!=='application/json')return error(403,'请求来源不正确')
    req.setEncoding('utf8')
    let body=''
    for await(const part of req){body+=part;if(body.length>4000000)return error(413,'图片过大')}
    let input
    try{input=JSON.parse(body)}catch{return error(400,'请求格式错误')}
    if(['/setup','/login','/logout'].includes(route))return auth.login(route,input?.password,token,res,json,error)
    if(['/checkout','/advance','/refund'].includes(route)){
      return json(store.transaction(()=>processOrder(route,input||{})))
    }
    const {cents,active,photo,version:v}=input||{}
    let code=input?.code,product
    if(route==='/create'){
      const {name,cat,group,spec}=input||{}
      if(typeof name!=='string'||!name.trim()||name.length>100||typeof spec!=='string'||spec.length>60)return error(400,'请检查商品名称和规格')
      if(!Number.isInteger(cat)||cat<1||cat>=catalog[0].length||!Number.isInteger(group)||(cat===1?group<1||group>=page.data.groups.length:group!==0))return error(400,'请选择商品分类')
      if(typeof code!=='string'||!/^[-a-zA-Z0-9_]{0,40}$/.test(code))return error(400,'条码仅支持数字、字母、短横线和下划线')
      if(!code)code='LOCAL-'+crypto.randomBytes(6).toString('hex')
      if(barcodes.has(code)||code in changes)return error(409,'该条码已存在，请搜索条码编辑原商品')
      product={custom:true,name:name.trim(),cat,group,spec:spec.trim(),code,barcodes:code,image:'',reference:false}
    }else{
      product=products.find(p=>p.code===code)||changes[code]
      if(typeof code!=='string'||!product||!Object.hasOwn(product,'cents'))return error(400,'未找到商品')
    }
    if(!Number.isSafeInteger(cents)||cents<((changes[code]?.cents??product.cents)===0?0:1)||cents>99999999||typeof active!=='boolean')return error(400,'请检查商品和价格')
    if(v!==version())return error(409,'商品已被修改，请刷新后重试')
    const entry={...(route==='/create'?product:changes[code]),cents,active}
    if(input.grams!==undefined){
      if(input.grams!==null&&(!Number.isSafeInteger(input.grams)||input.grams<1||input.grams>999999||!cents))return error(400,'每份重量须为 1 至 999999 整克，售价须大于零')
      entry.grams=input.grams
    }
    let upload
    if(photo){
      if(typeof photo!=='string'||!photo.startsWith('data:image/jpeg;base64,'))return error(400,'图片格式不支持')
      const bytes=Buffer.from(photo.slice(23),'base64')
      if(bytes.length<128||bytes.readUInt16BE(0)!==0xffd8||bytes.readUInt16BE(bytes.length-2)!==0xffd9)return error(400,'图片无效')
      const id=crypto.createHash('sha256').update(bytes).digest('hex')+'.jpg'
      upload={id,bytes}
      entry.image='uploads/'+id
      entry.reference=false
    }
    store.transaction(()=>{
      if(upload)store.run('INSERT OR IGNORE INTO photos VALUES(?,?)',upload.id,upload.bytes)
      store.saveProduct({...product,...entry})
    })
    changes[code]={...product,...entry}
    json({entry,version:version()})
  }catch(e){
    if([400,409].includes(e.status))return error(e.status,e.message)
    if(e instanceof URIError)return error(400,'地址格式错误')
    console.error(e.message);error(500,'操作失败，请检查本地文件')
  }
 })
}
const server=listener(false)
server.createGuestServer=()=>listener(true)
if(lan){
  const guests=server.createGuestServer()
  guests.listen(port,lan,()=>console.log('手机顾客页 http://'+lan+':'+port+'/'))
  server.on('close',()=>guests.close())
}
server.listen(port,'127.0.0.1',()=>console.log('本机店铺已启动 http://'+host+'/admin'))
module.exports=server

