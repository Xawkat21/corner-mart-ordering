const crypto=require('node:crypto')
module.exports=function auth(store,port){
  const cookie='shopSession'+port+'='
  const sessions=new Map()
  let attempts=0,blockedUntil=0
  const owner=()=>store.get('SELECT * FROM owner WHERE id=1')
  function check(req){
    const token=req.headers.cookie?.split(/; */).find(x=>x.startsWith(cookie))?.slice(cookie.length)
    for(const [id,expires] of sessions)if(expires<=Date.now())sessions.delete(id)
    return sessions.has(token)?token:null
  }
  function login(route,password,token,res,json,error){
    if(route==='/logout'){
      sessions.delete(token)
      res.setHeader('Set-Cookie',cookie+'; HttpOnly; SameSite=Strict; Path=/; Max-Age=0')
      return json({ok:true})
    }
    if(blockedUntil>Date.now())return error(429,'尝试次数过多，请一分钟后重试')
    if(typeof password!=='string'||password.length<10||password.length>128||!password.trim())return error(400,'密码长度应为 10 到 128 位')
    const row=owner()
    if((route==='/setup')===!!row)return error(409,'账户状态已变更，请刷新')
    const salt=row?.salt||crypto.randomBytes(16).toString('hex')
    const hash=crypto.scryptSync(password,salt,64,{N:32768,maxmem:67108864})
    if(!row)store.run('INSERT INTO owner VALUES(1,?,?)',salt,hash)
    else if(!crypto.timingSafeEqual(hash,row.hash)){
      if(++attempts>=5){blockedUntil=Date.now()+60000;attempts=0}
      return error(401,'密码错误')
    }
    attempts=0
    const id=crypto.randomBytes(32).toString('hex')
    sessions.set(id,Date.now()+8*3600000)
    res.setHeader('Set-Cookie',cookie+id+'; HttpOnly; SameSite=Strict; Path=/; Max-Age=28800')
    json({ok:true})
  }
  return {check,owner,login}
}