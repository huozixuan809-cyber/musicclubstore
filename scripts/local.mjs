// Local M4 preview only. Never connects to a remote database, storage bucket, or email provider.
import {createServer} from 'node:http'
import {readFileSync} from 'node:fs'
import {randomBytes} from 'node:crypto'
import {localDB} from '../server/db.mjs'
import {makeOwner,current} from '../server/auth.mjs'
import {staff,published} from '../server/shop.mjs'
import {handle} from '../server/api.mjs'
import {resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
export const origin='http://localhost:3000'
export async function setup(db){
  if(!db.local)throw Error('本地预览禁止使用外部数据库')
  if((await db.list('users')).length)return
  const email='owner@musicclubstore.test'
  const password=randomBytes(12).toString('base64url')
  async function submit(path,data){
    const res=await handle(new Request(origin+'/api/v1/auth/'+path,{method:'POST',headers:{origin,'content-type':'application/json'},body:JSON.stringify(data)}),db)
    if(!res.ok)throw Error((await res.json()).message)
  }
  await submit('register',{email,password,confirm:password,agree:true})
  const token=readFileSync(db.dir+'/mailbox.txt','utf8').trim().split('#').at(-1).split('\n')[0]
  await submit('verify-email',{token})
  await makeOwner(db,email)
  return {email,password}
}
const pageHeaders={'Content-Type':'text/html; charset=utf-8','Cache-Control':'private, no-store',
  'X-Frame-Options':'DENY','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer'}
export async function route(db,req){
  if(!db.local)throw Error('仅限本地预览')
  const {pathname:path,origin:localOrigin}=new URL(req.url)
  if(![origin,'http://127.0.0.1:3000'].includes(localOrigin))return new Response(null,{status:403})
  if(path.startsWith('/api/v1/'))return handle(req,db,localOrigin)
  if(req.method!=='GET')return new Response(null,{status:405})
  if(path==='/studio.js')return new Response(readFileSync('.offline/studio.js'),{headers:{'Content-Type':'text/javascript'}})
  if(path==='/style.css')return new Response('img,svg{display:block}'+readFileSync('app/globals.css','utf8').slice(readFileSync('app/globals.css','utf8').indexOf('\n')),{headers:{'Content-Type':'text/css'}})
  if(/^\/art\/[a-z]+\.webp$/.test(path))return new Response(readFileSync('public'+path),{headers:{'Content-Type':'image/webp'}})
  const purchase=/^\/purchase\/[a-z0-9_-]{1,80}$/.test(path)
  const history=/^\/account\/orders(?:\/ASMR[0-9A-F]{20})?$/.test(path)
  const screen=purchase?'purchase':history?'orders':path.slice(1)
  const catalog=await published(db)
  const slug=path.split('/')[2]
  let props
  if(path==='/'||path==='/products'||(path==='/products/'+slug&&catalog.items.some(p=>p.slug===slug))){
    props={catalog,page:slug?'detail':path==='/'?'home':'list',slug}
  }else if(purchase||history||['account/resources','login','register','forgot-password','verify-email','reset-password','account','admin'].includes(screen)){
    if(purchase||history||screen==='account/resources'||screen==='admin'||screen==='account'){
      const {u}=await current(db,req)
      if(!u)return Response.redirect(localOrigin+'/login?next='+encodeURIComponent(path))
      if(screen==='admin'&&!staff(u))return new Response('无权限',{status:403,headers:pageHeaders})
    }
    props={screen,identifier:purchase?slug:path.split('/')[3],site:catalog.site,demo:true}
  }else return new Response('页面不存在',{status:404,headers:pageHeaders})
  const state=JSON.stringify(props).replaceAll('<','\\u003c')
  return new Response('<!doctype html><html lang="zh-CN"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>萱萱音声工作室 · 本地预览</title><link rel="stylesheet" href="/style.css"></head><body><div id="app"></div><script id="state" type="application/json">'+state+'</script><script src="/studio.js"></script></body></html>',{headers:pageHeaders})
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
  process.env.APP_URL=origin
  const db=localDB()
  db.testPayments=process.argv.includes('--test-payments')
  const server=createServer(async(incoming,out)=>{
    try{
      if(!['localhost:3000','127.0.0.1:3000'].includes(incoming.headers.host)){out.writeHead(403).end();return}
      let length=0
      const chunks=[]
      for await(const data of incoming){
        length+=data.length
        if(length>4*1024*1024){out.writeHead(413).end();return}
        chunks.push(data)
      }
      const req=new Request('http://'+incoming.headers.host+incoming.url,{method:incoming.method,headers:incoming.headers,body:length?Buffer.concat(chunks):undefined})
      const response=await route(db,req)
      out.writeHead(response.status,Object.fromEntries(response.headers))
      out.end(Buffer.from(await response.arrayBuffer()))
    }catch{out.writeHead(500).end('Local preview error')}
  })
  server.on('error',err=>{console.error('本地启动失败',err.code);process.exitCode=1})
  server.listen(3000,'127.0.0.1',async()=>{
    const owner=await setup(db)
    console.log('工作室本地预览  '+origin+'\n后台  '+origin+'/admin')
    if(owner)console.log('仅本地有效，首次登录请保存测试账号\n邮箱  '+owner.email+'\n密码  '+owner.password)
    console.log('本地测试邮件  '+db.dir+'/mailbox.txt\n按 Control + C 停止。')
  })
}
