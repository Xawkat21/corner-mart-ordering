const {DatabaseSync}=require('node:sqlite')
const fs=require('node:fs')
const path=require('node:path')

module.exports=function open(dir,base){
  const db=new DatabaseSync(path.join(dir,'shop.db'))
  const run=(sql,...args)=>db.prepare(sql).run(...args)
  const all=(sql,...args)=>db.prepare(sql).all(...args)
  const get=(sql,...args)=>db.prepare(sql).get(...args)
  function transaction(work){
    db.exec('BEGIN IMMEDIATE')
    try{const value=work();db.exec('COMMIT');return value}
    catch(e){db.exec('ROLLBACK');throw e}
  }
  db.exec('PRAGMA foreign_keys=ON;PRAGMA busy_timeout=3000')
  const saveProduct=({code,name,cents,active,grams,...details},edited=1)=>run(
    'INSERT INTO products(code,name,cents,active,grams,details,edited) VALUES(?,?,?,?,?,?,?) ON CONFLICT(code) DO UPDATE SET cents=excluded.cents,active=excluded.active,grams=excluded.grams,details=excluded.details,edited=1',
    code,name,cents,Number(active!==false),grams??null,JSON.stringify(details),edited)
  function insertOrder(o){
    if(o.items.reduce((s,i)=>s+i.cents*i.qty,0)!==o.total||o.refunds.reduce((s,r)=>s+r.amount,0)!==o.refunded)throw Error('订单金额不一致 #'+o.id)
    const id=run('INSERT INTO orders(id,key,total,time,step,refunded) VALUES(?,?,?,?,?,?)',o.id??null,o.key,o.total,o.time,o.step,o.refunded).lastInsertRowid
    for(const i of o.items)run('INSERT INTO lines VALUES(?,?,?,?,?,?,?)',id,i.code,i.name,i.spec??'',i.qty,i.cents,i.grams||0)
    for(const r of o.refunds)run('INSERT INTO refunds(orderId,amount,time) VALUES(?,?,?)',id,r.amount,r.time)
    return id
  }
  const version=get('PRAGMA user_version').user_version
  if(version>1)throw Error('请使用新版程序')
  if(!version)transaction(()=>{
    db.exec([
      'CREATE TABLE owner(id INTEGER PRIMARY KEY CHECK(id=1),salt TEXT NOT NULL,hash BLOB NOT NULL)',
      'CREATE TABLE photos(id TEXT PRIMARY KEY,bytes BLOB NOT NULL)',
      'CREATE TABLE products(code TEXT PRIMARY KEY,name TEXT NOT NULL,cents INTEGER NOT NULL CHECK(cents>=0),active INTEGER NOT NULL CHECK(active IN(0,1)),grams INTEGER CHECK(grams>0),details TEXT NOT NULL,edited INTEGER NOT NULL)',
      'CREATE TABLE orders(id INTEGER PRIMARY KEY,key TEXT UNIQUE NOT NULL,total INTEGER NOT NULL CHECK(total>0),time INTEGER NOT NULL,step INTEGER NOT NULL CHECK(step BETWEEN 0 AND 3),refunded INTEGER NOT NULL CHECK(refunded BETWEEN 0 AND total))',
      'CREATE INDEX order_time ON orders(time)',
      'CREATE TABLE lines(orderId INTEGER REFERENCES orders,code TEXT,name TEXT NOT NULL,spec TEXT,qty INTEGER NOT NULL CHECK(qty>0),cents INTEGER NOT NULL CHECK(cents>0),grams INTEGER NOT NULL,PRIMARY KEY(orderId,code))',
      'CREATE TABLE refunds(id INTEGER PRIMARY KEY,orderId INTEGER NOT NULL REFERENCES orders,amount INTEGER NOT NULL CHECK(amount>0),time INTEGER NOT NULL)',
      'CREATE INDEX refund_order ON refunds(orderId)',
      'PRAGMA user_version=1'
    ].join(';'))
    function legacy(name,fallback){
      const file=path.join(dir,name+'.json')
      return fs.existsSync(file)?JSON.parse(fs.readFileSync(file,'utf8')):fallback
    }
    const changes=legacy('商品修改',{})
    const index=new Map(base.map(p=>[p.code,p]))
    for(const p of base)saveProduct(p,0)
    for(const [code,patch] of Object.entries(changes)){
      if(!index.has(code)&&!patch.custom)throw Error('旧商品条码未匹配 '+code)
      if(patch.image?.startsWith('uploads/')){
        const id=path.basename(patch.image)
        if(!/^[a-f0-9]{64}\.jpg$/.test(id))throw Error('图片名称异常')
        run('INSERT OR IGNORE INTO photos VALUES(?,?)',id,fs.readFileSync(path.join(dir,id)))
      }
      saveProduct({...index.get(code),...patch,code})
    }
    for(const o of legacy('订单',[]))insertOrder(o)
  })
  function changes(){
    const rows=all('SELECT * FROM products WHERE edited=1 ORDER BY rowid')
    return Object.fromEntries(rows.map(({code,name,cents,grams,active,details})=>
      [code,{...JSON.parse(details),code,name,cents,grams,active:!!active}]))
  }
  function orders(){
    const rows=all('SELECT id,time,total,step,refunded FROM orders ORDER BY id')
    const index=new Map(rows.map(o=>[o.id,Object.assign(o,{items:[],refunds:[]})]))
    for(const {orderId,...i} of all('SELECT * FROM lines ORDER BY rowid'))index.get(orderId).items.push(i)
    for(const {orderId,...r} of all('SELECT orderId,amount,time FROM refunds ORDER BY id'))index.get(orderId).refunds.push(r)
    return rows
  }
  return {db,run,get,all,changes,transaction,saveProduct,insertOrder,orders}
}