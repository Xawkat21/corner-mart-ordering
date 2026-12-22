const [cats,items]=require('./catalog')
// 同一展示项保留所有条码，已配不同包装图的商品分开显示。
function standardName(name){
  return name.trim()
    .replace(/^百事可乐型汽水2升$/,'百事可乐 2升')
}
function compact(text){
  return standardName(text).toLowerCase().replace(/\s+/g,'')
    .replace(/(\d)毫升/g,'$1ml').replace(/(\d)升/g,'$1l')
    .replace(/(\d)(千克|公斤)/g,'$1kg').replace(/(\d)克/g,'$1g')
}
const cards=new Map()
for(const item of items){
  const [cat,name,spec,cents,code,brand,image]=item
  const key=JSON.stringify([cat,compact(name),spec,cents,brand,image])
  if(!cards.has(key)) cards.set(key,{item:[cat,standardName(name),...item.slice(2)],codes:[],aliases:[]})
  cards.get(key).codes.push(code)
  cards.get(key).aliases.push(name)
}
const counts=cats.map(()=>0)
const names=new Map()
cards.forEach(({item:[cat,name]})=>{
  counts[cat]++
  names.set(name,(names.get(name)||0)+1)
})
const groups=['全部','面包饼干','肠类','方便面','速食','薯片膨化','辣味零食','糖果巧克力','坚果干果','肉类零食','其他食品']
function foodGroup(name){
  if(/果冻|布丁|果粒爽|木糖醇|奇趣糖|风车糖|屁屁糖|酸糖|跳跳糖/.test(name))return 7
  if(/肠/.test(name))return 2
  if(/汤饭|炒饭|自热|自然火锅|年糕|米饭|米粉(?!.*营养)|酸辣粉|宽粉|凉皮|粉丝|凉粉|披萨|八宝粥|火锅粉|手抓饼|罐头|速食/.test(name)&&!/婴幼儿|营养|钙营养/.test(name))return 4
  if(/方便面|泡面|火鸡面|拉面|牛肉面|牛肉味面|袋面|拌面|粉面菜蛋|牛肉桶|母亲烩面|汤面|小面(?!筋)|干脆面|桶面|干煸炒面|鸡肉炒面|一碗两种面|酸汤面|泡椒面/.test(name))return 3
  if(/面包|饼干|曲奇|威化|蛋糕|吐司|蛋黄派|巧克力派|好丽友派|奥利奥|雪饼|仙贝|三明治|饼干棒|百奇|萨其马|麻花|甜甜圈|月饼|奶油饼|三文治|汉堡|小馒头|煎饼|巧芯派|注心派|蛋卷/.test(name))return 1
  if(/薯愿|薯片|薯条|薯棒|虾条|虾片|呀土豆|好丽友薯|爆米花|锅巴|膨化|可比克|米饼|玉米片/.test(name))return 5
  if(/辣条|面筋|魔芋|素毛肚|辣片|豆皮|豆干|素肉/.test(name))return 6
  if(/巧克力|软糖|奶糖|硬糖|果糖|夹心糖|糖果|口香糖|泡泡糖|棒棒糖|棉花糖|薄荷糖|德芙|士力架|益达|炫迈|阿尔卑斯/.test(name))return 7
  if(/葵花籽|兰花豆|无花果|瓜子|坚果|花生|巴旦木|腰果|葡萄干|核桃仁|果干|开心果|红枣|山楂片|杏干|松子/.test(name))return 8
  if(/鸡肉干|烤羊肉|牛板筋|鸭心|鸡爪|鸡腿|鸡翅|牛肉干|肉脯|鸭脖|鸭翅|凤爪|烤脖|烤腿|牛筋|烤小腿|小鱼|肉松|鹌鹑蛋/.test(name))return 9
  return 10
}
const goods=Array.from(cards.values(),({item:[cat,name,spec,cents,code,brand,image,reference],codes,aliases},id)=>({
  id,cat,reference:!!reference,group:cat===1?foodGroup(name):0,name,spec:spec==='无'?(names.get(name)>1?'条码尾号 '+code.slice(-4):brand):spec,cents,code,brand,image,barcodes:codes.join(' '),aliases:aliases.join(' ').toLowerCase(),price:(cents/100).toFixed(2),qty:0
}))
const ordered=goods.slice().sort((a,b)=>a.cat-b.cat || Number(!!b.image)-Number(!!a.image))
const height=120, headingHeight=42
Page({
  data:{groups,group:0,cats,counts,cat:1,query:'',rows:[],count:0,total:'0.00',stage:'shop',top:0},
  onLoad(){this.refresh({},0)},
  indexAt(top){
    let lo=0,hi=this.matches.length
    while(lo+1<hi){
      const mid=(lo+hi)>>1
      if(this.offsets[mid]<=top) lo=mid
      else hi=mid
    }
    return lo
  },
  windowRows(top){
    const index=this.indexAt(top)
    this.start=Math.max(0,index-12)
    const rows=this.matches.slice(this.start,this.start+44).map((g,i)=>({...g,heading:this.headings[this.start+i]}))
    return {rows,before:this.offsets[this.start],after:this.offsets[this.matches.length]-this.offsets[this.start+rows.length]}
  },
  active(top,stage=this.data.stage){
    const item=this.matches[this.indexAt(top)]
    const cat=item && stage==='shop' ? item.cat : 0
    return {cat,anchor:'tab'+Math.max(0,cat-2)}
  },
  scroll(e){
    const top=this.position=Math.max(0,e.detail.scrollTop)
    const index=this.indexAt(top)
    const change=this.active(top)
    if(index<this.start+4 && this.start>0 || index>=this.start+26)
      this.setData({...change,...this.windowRows(top)})
    else if(change.cat!==this.data.cat) this.setData(change)
  },
  refresh(change={},jump){
    const {query,stage,group}=Object.assign({},this.data,change)
    const q=query.trim().toLowerCase()
    const normalized=compact(q)
    this.matches=stage==='shop' ? ordered.filter(g=>(!group || g.cat!==1 || g.group===group) && ((g.name+' '+g.spec+' '+g.barcodes+' '+g.brand+' '+g.aliases).toLowerCase().includes(q) || compact(g.name).includes(normalized))) : goods.filter(g=>g.qty)
    this.offsets=[0]
    this.headings=this.matches.map((g,i)=>{
      const heading=stage==='shop' && (!i || g.cat!==this.matches[i-1].cat)
      this.offsets.push(this.offsets[i]+height+(heading?headingHeight:0))
      return heading
    })
    const count=goods.reduce((n,g)=>n+g.qty,0)
    const total=(goods.reduce((n,g)=>n+g.cents*g.qty,0)/100).toFixed(2)
    const top=jump===undefined?Math.min(this.position,this.offsets[Math.max(0,this.matches.length-1)]):jump
    const update={foodCount:group?this.matches.filter(g=>g.cat===1).length:counts[1],...change,...this.windowRows(top),count,total}
    Object.assign(update,this.active(top,stage))
    if(jump===undefined) return this.setData(update)
    const previous=this.position||0
    this.position=top
    this.setData({top:previous},()=>this.setData({...update,top}))
  },
  chooseGroup(e){this.refresh({group:Number(e.currentTarget.dataset.id)},0)},
  search(e){this.refresh({group:0,query:e.detail.value},0)},
  choose(e){
    const cat=Number(e.currentTarget.dataset.id)
    const index=cat?ordered.findIndex(g=>g.cat===cat):0
    if(index>=0)this.refresh({group:0,query:''},index*height+Math.max(0,cat-1)*headingHeight)
  },
  adjust(e){
    const {id,step}=e.currentTarget.dataset
    const g=goods[id]
    if(!g || g.cents<=0 || ![1,-1].includes(Number(step)) || g.qty+Number(step)<0) return
    g.qty+=Number(step)
    this.refresh()
  },
  back(){this.refresh({stage:'shop'},this.savedTop||0)},
  next(){
    if(!this.data.count) return
    if(this.data.stage==='shop') {this.savedTop=this.position;this.refresh({stage:'check'},0)}
    else if(this.data.stage==='check') this.setData({stage:'done'})
  },
  reset(){
    goods.forEach(g=>g.qty=0)
    this.refresh({stage:'shop',group:0,query:''},0)
  }
})
