import {orderStats} from './order-query.mjs'
import {publicCatalog} from '../lib/catalog.ts'
import {defaults} from '../lib/site.ts'
import {str,profile} from './auth.mjs'
import {check,audit} from './db.mjs'
import {randomUUID} from 'node:crypto'

export async function seed(db){
  if(db.local && !(await db.get('system','seed'))){
    const {products,categories,resources}=await import('../lib/demo.ts')
    try{
      await db.write([['system',{_id:'seed'}],...products.map(p=>['products',{...p,_id:p.slug}]),
        ...categories.map(c=>['categories',{...c,_id:c.id}]),...resources.map(r=>['deliveryResources',{...r,_id:r.id,provider:'百度网盘'}])])
    }catch(e){if(!await db.get('system','seed'))throw e}
  }
}
async function rows(db){
  await seed(db)
  const [products,categories,resources,settings]=await Promise.all([
    db.list('products'),db.list('categories'),db.list('deliveryResources'),db.get('siteSettings','main')])
  products.sort((a,b)=>Number(!!b.pinned)-Number(!!a.pinned)||a.sortOrder-b.sortOrder)
  return {products,categories,resources,settings:settings||{_id:'main',rev:0,...defaults}}
}
export async function published(db){
  const {products,categories,resources,settings}=await rows(db)
  const site=Object.fromEntries(Object.keys(defaults).map(k=>[k,settings[k]??defaults[k]]))
  return {...publicCatalog(products,resources,categories),site,demo:db.local}
}
export const staff=u=>!!u?.verifiedAt && ['OWNER','ADMIN','SUPPORT'].includes(u.role)
const oneOf=(value,options)=>{check(options.includes(value),'选项无效');return value}
const integer=(n,max=9999999)=>{check(Number.isSafeInteger(n)&&n>=0&&n<=max,'金额或排序值无效');return n}
function idOf(raw){
  check(typeof raw==='string' && /^[a-z0-9_-]{1,80}$/.test(raw) && !Object.hasOwn(Object.prototype,raw),'编号格式错误')
  return raw
}
export async function mediaRef(db,v,kind){
  if(!v)return ''
  if(kind==='public' && /^\/art\/(rain|cafe|sea|sakura|avatar|night|train|forest|library)\.webp$/.test(v))return v
  const id=idOf(str(v,100).replace(/^\/api\/v1\/media\//,''))
  check((await db.get('media',id))?.kind===kind,'请选择对应类型的图片')
  return '/api/v1/media/'+id
}
export async function admin({db,u,path,body:b,json,req}){
  check(staff(u),'没有管理权限',403)
  const owner=u.role==='OWNER',support=u.role==='SUPPORT'
  if(path==='admin/dashboard' && req.method==='GET'){
    const users=(await db.list('users')).map(v=>support?{id:v._id,email:v.email[0]+'***',role:v.role,disabled:v.disabled}:profile(v))
    const stats=await orderStats(db)
    if(support)return json({users,stats})
    const state=await rows(db)
    if(!owner)delete state.settings
    return json({...state,users,stats,logs:owner?(await db.list('operationLogs')).sort((a,b)=>b.createdAt.localeCompare(a.createdAt)).slice(0,60):[]})
  }
  check(!support && req.method==='POST','无权执行该操作',403)
  const commit=async(changes,target)=>{
    await db.write([...changes,audit(u,path,target)])
    return json({ok:true})
  }
  if(path==='admin/users'){
    const user=await db.get('users',idOf(b.id))
    check(user && user.role!=='OWNER' && user._id!==u._id,'不能修改此用户',403)
    check(owner || (user.role==='USER' && b.role==='USER'),'仅站主可管理工作人员',403)
    user.role=oneOf(b.role,['USER','ADMIN','SUPPORT'])
    check(user.role==='USER'||user.verifiedAt,'请先完成邮箱验证')
    user.disabled=b.disabled===true
    user.epoch++
    return commit([['users',user]],user._id)
  }
  const state=await rows(db)
  const base=(id)=>({_id:id,rev:integer(b.rev??0)})
  if(path==='admin/settings'){
    check(owner,'仅站主可修改网站设置',403)
    const doc=base('main')
    for(const key of Object.keys(defaults)){
      doc[key]=['avatar','banner'].includes(key)?await mediaRef(db,b[key],'public')||defaults[key]:
        str(b[key]??'',key==='name'||key==='brand'?48:4000,['name','brand'].includes(key))
    }
    for(const channel of ['alipay','wechat']){
      const item=b[channel]||{}
      const qr=await mediaRef(db,item.qr,'payment')
      check(!item.enabled||qr,'启用支付渠道前请上传收款码')
      doc[channel]={enabled:item.enabled===true,qr,note:str(item.note||'',500)}
    }
    return commit([['siteSettings',doc]],'main')
  }
  if(path==='admin/categories'){
    const id=idOf(b.id||randomUUID())
    const row={...base(id),id,name:str(b.name,40,true),sortOrder:integer(b.sortOrder??0),status:oneOf(b.status,['ACTIVE','ARCHIVED'])}
    check(!state.categories.some(c=>c.id!==id&&c.name===row.name),'该分类已存在')
    return commit([['categories',row]],id)
  }
  if(path==='admin/resources'){
    const id=idOf(b.id||randomUUID())
    const groupUrl=str(b.groupUrl||'',1000)
    check(!groupUrl || (URL.canParse(groupUrl)&&new URL(groupUrl).protocol==='https:'),'请输入 HTTPS 群链接')
    const row={...base(id),id,publicName:str(b.publicName,80,true),publicSummary:str(b.publicSummary,300,true),
      provider:str(b.provider,50,true),groupName:str(b.groupName||'',80),groupNo:str(b.groupNo||'',100),
      groupUrl,privateQrKey:await mediaRef(db,b.privateQrKey,'delivery'),instructions:str(b.instructions||'',2000),status:oneOf(b.status,['ACTIVE','ARCHIVED'])}
    return commit([['deliveryResources',row]],id)
  }
  if(path==='admin/reorder'){
    check(Array.isArray(b.items) && b.items.length===state.products.length && new Set(b.items.map(x=>x.slug)).size===b.items.length,'请刷新列表')
    const changes=b.items.map(({slug,rev},sortOrder)=>{
      const item=state.products.find(p=>p.slug===slug)
      check(item&&item.rev===rev,'商品已发生变化，请刷新',409)
      return ['products',{...item,sortOrder}]
    })
    return commit(changes,'sortOrder')
  }
  check(path==='admin/products','请求不存在',404)
  const slug=idOf(b.slug||randomUUID()),type=oneOf(b.type,['SINGLE','BUNDLE'])
  const ids=b.resourceIds
  check(Array.isArray(ids)&&ids.length<=100 && new Set(ids).size===ids.length && (type==='SINGLE'?ids.length===1:ids.length>=2),'单合集选一项，套餐至少选两个不同的合集')
  const status=oneOf(b.status,['DRAFT','PUBLISHED','ARCHIVED'])
  const available=x=>status!=='PUBLISHED'||x.status==='ACTIVE'
  check(state.categories.some(c=>c.id===b.categoryId&&available(c))&&ids.every(id=>state.resources.some(r=>r.id===id&&available(r))),'分类或合集缺失、已归档')
  const row={...base(slug),slug,type,resourceIds:ids,categoryId:b.categoryId,status,
    name:str(b.name,80,true),summary:str(b.summary,200,true),description:str(b.description,4000,true),
    cover:await mediaRef(db,b.cover,'public'),priceFen:integer(b.priceFen,99999999),
    pinned:b.pinned===true,featured:b.featured===true,sortOrder:integer(b.sortOrder??0),
    tags:str(b.tags?.join(',' )||'',300).split(/[,，]/).map(s=>s.trim()).filter(Boolean),version:(b.rev||0)+1}
  check(row.cover && row.priceFen>0,'请上传封面并填写大于零的价格')
  return commit([['products',row]],slug)
}
