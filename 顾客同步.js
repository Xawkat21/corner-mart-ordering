let previous=''
const addedCodes=new Set()
function syncShop(state){
  if(p.data.stage==='done'||submitting)return
  const serialized=JSON.stringify(state)
  if(previous===serialized)return
  const first=!previous
  previous=serialized
  for(const item of Object.values(state)){
    if(!item.custom||addedCodes.has(item.code))continue
    goods.push({...item,id:goods.length,brand:'',aliases:'',qty:0})
    addedCodes.add(item.code)
  }
  const cartChanged=goods.some(g=>g.qty&&state[g.code]&&(!state[g.code].active||state[g.code].cents!==g.cents||(state[g.code].grams||0)!==(g.grams||0)))
  counts.fill(0)
  ordered.length=0
  for(const item of goods){
    const update=state[item.code]
    if(update){
      Object.assign(item,update)
      item.price=(item.cents/100).toFixed(2)
    }
    if(item.active===false){item.qty=0;continue}
    counts[item.cat]++
    ordered.push(item)
  }
  ordered.sort((a,b)=>a.cat-b.cat||Number(!!b.image)-Number(!!a.image))
  p.refresh(p.data.stage!=='shop'&&!goods.some(x=>x.qty)?{stage:'shop'}:{},first?0:undefined)
  if(cartChanged)alert('商品重量、价格或上架状态有变化，请核对购物车。')
}
// 局域网 HTTP 页面可能没有 randomUUID，仍用浏览器随机源生成 UUID v4。
function checkoutKey(){
  if(crypto.randomUUID)return crypto.randomUUID()
  const bytes=crypto.getRandomValues(new Uint8Array(16))
  bytes[6]=(bytes[6]&15)|64
  bytes[8]=(bytes[8]&63)|128
  const hex=Array.from(bytes,b=>b.toString(16).padStart(2,'0')).join('')
  return [hex.slice(0,8),hex.slice(8,12),hex.slice(12,16),hex.slice(16,20),hex.slice(20)].join('-')
}
let submitting=false,pending=null
const nextStage=p.next.bind(p),resetCart=p.reset.bind(p)
p.next=async()=>{
  if(submitting||!p.data.count)return
  if(p.data.stage!=='check')return nextStage()
  const lines=goods.filter(g=>g.qty).map(g=>({code:g.code,qty:g.qty,cents:g.cents,grams:g.grams||0}))
  const signature=JSON.stringify(lines)
  if(pending?.signature!==signature)pending={signature,key:checkoutKey()}
  submitting=true
  $('.app').inert=true
  try{
    const r=await fetch('/api/v1/checkout',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({lines,key:pending.key})})
    if(!r.ok)throw Error(await r.text())
    const {id}=await r.json()
    p.orderId=id
    nextStage()
    pending=null
  }catch(e){alert('提交未确认，请检查老板端订单后重试。'+e.message)}
  finally{submitting=false;$('.app').inert=false}
}
p.reset=()=>{p.orderId=null;resetCart();previous=''}
syncShop(INITIAL_STATE)
async function checkShop(){
  if(!document.hidden){
    try{const r=await fetch('/api/v1/changes');if(r.ok)syncShop(await r.json())}catch{}
  }
  setTimeout(checkShop,2000)
}
checkShop()
