import {orders} from './orders.mjs'
import {storage,check,Problem} from './db.mjs'
import {current,accounts,limit} from './auth.mjs'
import {admin,published} from './shop.mjs'
import {image,upload} from './media.mjs'

function json(data,cookie,status=200){
  const headers={'Cache-Control':'private, no-store'}
  if(cookie)headers['Set-Cookie']=cookie
  return Response.json(data,{headers,status})
}
export async function handle(req,database,localOrigin=undefined){
  try{
    const db=database||await storage()
    const path=new URL(req.url).pathname.slice('/api/v1/'.length)
    const origin=db.local && localOrigin ? localOrigin : new URL(process.env.APP_URL||'http://localhost:3000').origin
    const write=req.method!=='GET'
    if(write){
      check(req.headers.get('origin')===origin,'来源不符，请从本站操作',403)
      check(db.local || origin.startsWith('https://') || (process.env.NODE_ENV!=='production'&&origin==='http://localhost:3000'),'生产环境需要 HTTPS',503)
      if(path.startsWith('auth/'))await limit(db,'auth:'+(process.env.VERCEL?req.headers.get('x-vercel-forwarded-for'):'local'),80)
    }
    const ctx={db,req,path,origin,json,...await current(db,req),body:{}}
    if(path.startsWith('media/')&&!write)return await image(ctx)
    if(path==='media'&&req.method==='POST')return await upload(ctx)
    if(write){
      check(req.headers.get('content-type')?.split(';')[0]==='application/json','需要 JSON 请求')
      const text=await req.text()
      const deliveryWrite=/^admin\/orders\/[^/]+\/(deliver|revise-delivery)$/.test(path)
      check(text.length<(deliveryWrite?500000:65536),'数据过长')
      try{ctx.body=JSON.parse(text)}catch{check(false,'数据格式错误')}
      check(ctx.body && typeof ctx.body==='object'&&!Array.isArray(ctx.body),'数据格式错误')
    }
    if(/^(?:admin\/)?orders(?:\/|$)|^purchase\//.test(path))return await orders(ctx)
    if(path.startsWith('admin/'))return await admin(ctx)
    if(path.startsWith('auth/'))check(req.method==='POST','请求方式错误',405)
    if(path.startsWith('auth/')||path==='users/me')return await accounts(ctx)
    if(!write && ['site','products','categories'].includes(path.split('/')[0])){
      const c=await published(db)
      if(path==='site')return json(c.site)
      if(path==='categories')return json(c.categories)
      if(path==='products')return json(c.items)
      const item=c.items.find(p=>'products/'+p.slug===path)
      if(item)return json(item)
    }
    throw new Problem('请求不存在',404)
  }catch(e){
    if(e instanceof Problem)return json({message:e.message},null,e.status)
    console.error('musicclubstore 请求失败',e.name,e.code)
    return json({message:'服务暂时不可用，请检查配置或稍后重试'},null,503)
  }
}
