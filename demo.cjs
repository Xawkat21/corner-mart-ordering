const fs=require('node:fs')
const path=require('node:path')
process.chdir(__dirname)
const dest='演示版'
const data=[
 [1,'燕麦饼干','100克',650],[1,'鸡肉肠','50克',250],[1,'番茄方便面','袋',350],[1,'即食米饭','盒',900],
 [2,'柠檬气泡水','500ml',400],[3,'原味酸奶','杯',350],[4,'苹果','散称',480],[4,'香梨','散称',520],
 [5,'番茄','散称',350],[5,'黄瓜','散称',290],[6,'鸡蛋','6枚',680],[7,'香草雪糕','支',300],
 [8,'大米','1公斤',890],[9,'米醋','瓶',500],[10,'纸巾','包',150],[11,'洗手液','瓶',980]
].map((row,i)=>[...row,'DEMO-'+(i+1),'','',false])
const page=fs.readFileSync('点单预览.html','utf8')
const marker='<script>const [cats,items]='
const start=page.indexOf(marker)+marker.length,end=page.indexOf('\n',start)
const [categories]=JSON.parse(page.slice(start,end))
fs.mkdirSync(dest)
fs.mkdirSync(path.join(dest,'miniapp'),{recursive:true})
for(const file of ['shop.cjs','store.cjs','auth.cjs','backup.cjs','登录.html','老板端.html','订单管理.js','顾客同步.js','来单提示.mp3','miniapp/order.js','README.md','test.cjs']){
 fs.copyFileSync(file,path.join(dest,file))
}
fs.writeFileSync(path.join(dest,'点单预览.html'),page.slice(0,start)+JSON.stringify([categories,data])+page.slice(end))
fs.writeFileSync(path.join(dest,'启动店铺.cmd'),fs.readFileSync('启动店铺.cmd','utf8').replaceAll('8787','8788').replace('cd /d','set "SHOP_DATA="\r\ncd /d'))
fs.writeFileSync(path.join(dest,'shop.cjs'),fs.readFileSync('shop.cjs','utf8').replace('SHOP_PORT||8787','SHOP_PORT||8788'))
fs.mkdirSync(path.join(dest,'店铺数据'))
const weights=Object.fromEntries(data.filter(r=>[4,5].includes(r[0])).map(r=>[r[4],{cents:r[3],active:true,grams:r[0]===4?300:500}]))
fs.writeFileSync(path.join(dest,'店铺数据','商品修改.json'),JSON.stringify(weights))
console.log('独立演示版已生成，使用端口 8788')