const money=n=>'¥'+(n/100).toFixed(2)
const dateTime=t=>new Date(t).toLocaleString('zh-CN',{hour12:false})
const statusOf=o=>o.refunded===o.total?'已登记全额退款':['待接单','已接单','备货中','已完成'][o.step]
const metric=(name,value)=>'<div><small>'+name+'</small><b>'+value+'</b></div>'
let orders=[],loaded=false,voiceOn=false,refundOrder,requestId=0,day=''
const chime=new Audio('/alert.mp3')
async function announce(text){
 try{
  chime.currentTime=0
  await chime.play()
  return
 }catch{}
 if(!('speechSynthesis' in window)){
  $('voiceState').textContent='浏览器不支持语音，请使用屏幕提醒。'
  return
 }
 const u=new SpeechSynthesisUtterance(text)
 u.lang='zh-CN'
 u.onerror=()=>{if(voiceOn)$('voiceState').textContent='语音播放失败，请检查中文语音、浏览器权限和电脑音量。'}
 speechSynthesis.speak(u)
}
$('voice').onclick=()=>{
 voiceOn=!voiceOn
 $('voice').textContent=voiceOn?'关闭来单语音':'开启来单语音'
 $('voiceState').textContent=voiceOn?'本页通过电脑扬声器播报新订单。请保持页面开启，刷新后需重新开启。':''
 if(voiceOn){
  $('voiceState').textContent='正在试听来单提示。请保持老板端开启，刷新后需重新开启语音。'
  chime.onended=()=>{if(voiceOn)$('voiceState').textContent='来单语音已开启 · 请保持页面开启，刷新后需重新开启。'}
  announce('已开启订单提醒')
 }else{chime.pause();window.speechSynthesis?.cancel()}
}
function salesReport(){
 const today=orders.filter(o=>new Date(o.time).toDateString()===day)
 const sales=new Map()
 let gross=0,refunds=0
 for(const o of today){
  gross+=o.total
  refunds+=o.refunded
  if(o.total===o.refunded)continue
  for(const i of o.items){
   const key=JSON.stringify([i.code,i.grams])
   const row=sales.get(key)||{...i,qty:0}
   row.qty+=i.qty
   sales.set(key,row)
  }
 }
 return '<div class="metrics">'+metric('今日订单净额',money(gross-refunds))+metric('今日下单数',today.length)+metric('今日订单原额',money(gross))+metric('今日订单已登记退款',money(refunds))+'</div>'+
 '<h2>今日商品销量</h2><p>按本机下单日期统计。全额退款登记后不计销量，部分退款登记只扣减订单金额。</p><section>'+
 ([...sales.values()].sort((a,b)=>b.qty-a.qty).map(i=>'<div class="row"><div class="desc">'+esc(i.name)+'<small>'+esc(i.code)+'</small></div><b>'+i.qty+(i.grams?' 份 · '+weightText(i.qty*i.grams):' 件')+'</b></div>').join('')||'<div class="row">今天还没有销量</div>')+'</section>'
}
function ticket(o,view){
 const balance=o.total-o.refunded
 const heading='<div class="opshead"><b>订单 #'+o.id+'</b><small>'+dateTime(o.time)+'</small><span class="badge">'+statusOf(o)+'</span></div>'
 const items=o.items.map(i=>'<p>'+esc(i.name)+' '+esc(i.grams?weightText(i.grams):i.spec||'')+' × '+i.qty+'　'+money(i.qty*i.cents)+(i.grams?' · 共'+weightText(i.grams*i.qty):'')+'</p>').join('')
 const refunds=o.refunds.map(r=>'<small>'+dateTime(r.time)+'　退款登记 '+money(r.amount)+'</small>').join('')
 const pay=view==='#payments'
 const summary='<p>订单金额 '+money(o.total)+'　登记退款 '+money(o.refunded)+'　<b>订单净额 '+money(balance)+'</b></p>'
 const actions=pay?'<small>未在线付款 · 暂无手续费和到账数据</small>':!balance?'':'<div class="actions"><button data-refund="'+o.id+'">登记退款</button>'+
 (view==='#orders'&&o.step<3?'<button class="primary" data-advance="'+o.id+'">'+['接单','开始备货','完成订单'][o.step]+'</button>':'')+'</div>'
 return '<article class="ticket">'+heading+items+summary+refunds+actions+'</article>'
}
function renderOrders(){
 const view=location.hash
 if(!['#orders','#refunds','#payments','#sales'].includes(view))return
 $('orderFilter').hidden=view!=='#orders'
 $('orderSearch').hidden=view==='#sales'
 if(view==='#sales'){$('tickets').innerHTML=salesReport();return}
 const q=$('orderSearch').value.trim().toLowerCase()
 const rows=orders.filter(o=>(view!=='#orders'||!$('orderFilter').value||statusOf(o)===$('orderFilter').value)&&
 (!q||('#'+o.id).includes(q)||o.items.some(i=>i.name.toLowerCase().includes(q))))
 $('tickets').innerHTML=rows.reverse().map(o=>ticket(o,view)).join('')||'<div class="ticket">暂无符合条件的订单</div>'
}
async function pollOrders(){
 const request=++requestId
 try{
  const r=await adminRequest('/orders')
  if(!r.ok)throw Error()
  const next=await r.json()
  if(request!==requestId)return
  $('opsError').textContent=''
  const today=new Date().toDateString()
  if(loaded&&today===day&&JSON.stringify(next)===JSON.stringify(orders))return
  if(loaded&&voiceOn&&next.length>orders.length)announce('收到'+(next.length-orders.length)+'笔新订单，请及时接单')
  orders=next;loaded=true;day=today
  const count=orders.filter(o=>statusOf(o)==='待接单').length
  $('incoming').hidden=!count
  $('incomingText').textContent='有 '+count+' 笔订单待接单，查看订单 →'
  renderOrders()
 }catch{$('opsError').textContent='订单服务连接失败，正在重试。'}
}
async function changeOrder(o,route,amount){
 const r=await adminRequest(route,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({id:o.id,step:o.step,refunded:o.refunded,amount})})
 if(!r.ok)throw Error(await r.text())
 await pollOrders()
}
$('tickets').onclick=async e=>{
 const b=e.target
 const o=orders.find(x=>x.id===Number(b.dataset.advance||b.dataset.refund))
 if(!o)return
 if(b.dataset.advance){
  b.disabled=true
  try{await changeOrder(o,'/advance')}catch(err){alert(err.message)}
  finally{b.disabled=false}
 }else{
  refundOrder=o
  $('refundSummary').textContent='订单 #'+o.id+' · 剩余可退 '+money(o.total-o.refunded)
  $('refundAmount').value=$('refundAmount').max=((o.total-o.refunded)/100).toFixed(2)
  $('refundError').textContent=''
  $('refundDialog').showModal()
 }
}
$('closeRefund').onclick=()=>$('refundDialog').close()
$('refundForm').onsubmit=async e=>{
 e.preventDefault()
 $('confirmRefund').disabled=true
 try{
  await changeOrder(refundOrder,'/refund',Math.round(+$('refundAmount').value*100))
  $('refundDialog').close()
 }catch(err){$('refundError').textContent=err.message}
 finally{$('confirmRefund').disabled=false}
}
$('orderSearch').oninput=$('orderFilter').onchange=renderOrders
window.addEventListener('hashchange',()=>{$('orderSearch').value='';$('orderFilter').value='';renderOrders()})
renderOrders()
pollOrders()
setInterval(pollOrders,2500)
