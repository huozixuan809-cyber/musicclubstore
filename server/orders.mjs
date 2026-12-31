import {randomBytes} from 'node:crypto'
import {publicCatalog} from '../lib/catalog.ts'
import {check,audit} from './db.mjs'
import {limit,now,str} from './auth.mjs'
import {staff,seed} from './shop.mjs'
import {delivery,library} from "./delivery.mjs"
import {revenue,findOrder,receipt,summary,duplicateInfo,listOrders,normalizeId,shanghaiDate} from './order-query.mjs'

const channels=['ALIPAY','WECHAT']
const changed='商品或收款方式已变更。已付款请勿重复付款，请保留账单并联系站主核对。'
const maskEmail=email=>email[0]+'***'+email.slice(email.indexOf('@'))
const maskPhone=phone=>phone?'***'+phone.slice(-4):''

async function checkout(db,slug,u){
  check(u.verifiedAt && u.email,'请先在个人中心验证邮箱',403)
  check(typeof slug==='string' && /^[a-z0-9_-]{1,80}$/.test(slug),'商品编号无效')
  await seed(db)
  const product=await db.get('products',slug)
  check(product?.status==='PUBLISHED',changed,409)
  const [category,resources,settings]=await Promise.all([
    db.get('categories',product.categoryId),
    Promise.all(product.resourceIds.map(id=>db.get('deliveryResources',id))),
    db.get('siteSettings','main')
  ])
  const [item]=publicCatalog([product],resources.filter(Boolean),[category].filter(Boolean)).items
  check(item && item.priceFen>0,changed,409)
  const simulation=!!(db.local && db.testPayments && !settings)
  const methods=[]
  for(const channel of channels){
    const pay=settings?.[channel.toLowerCase()]
    if(simulation)methods.push({channel})
    else if(pay?.enabled && pay.qr)methods.push({channel,qr:pay.qr,note:pay.note})
  }
  const guards=[['products',slug,product.rev],['categories',category.id,category.rev],
    ['siteSettings','main',settings?.rev??0],['users',u._id,u.rev],
    ...resources.map(r=>['deliveryResources',r.id,r.rev])]
  return {item,methods,simulation,guards,email:maskEmail(u.email),phone:maskPhone(u.phone),
    contents:resources.map(r=>({id:r.id,name:r.publicName,summary:r.publicSummary}))}
}

async function submit({db,u,req,body,json}){
  const idempotencyKey=req.headers.get('idempotency-key')
  check(idempotencyKey && /^[\w-]{8,128}$/.test(idempotencyKey),'提交标识无效，请刷新后重试')
  const key={userId:u._id,idempotencyKey}
  const existing=await findOrder(db,key)
  if(existing)return json(receipt(existing))
  await limit(db,'submit:'+u._id,30)
  const {transactionId,channel,productId,productVersion}=body
  check(typeof transactionId==='string' && transactionId.length<=128 &&
    transactionId.trim() && !/[\p{Cc}\p{Cf}]/u.test(transactionId),'请填写有效的交易单号，最多 128 个字符')
  check(channels.includes(channel),'请选择付款方式')
  const buyerRemark=str(body.buyerRemark??'',500)
  const {item,methods,simulation,contents,guards}=await checkout(db,productId,u)
  check(item.version===productVersion && methods.some(m=>m.channel===channel) &&
    simulation===(body.simulation===true),changed,409)
  const submittedAt=now()
  const prefix='ASMR'+shanghaiDate(new Date(submittedAt)).replaceAll('-','')
  for(let attempt=0;attempt<4;attempt++){
    const orderNo=prefix+randomBytes(6).toString('hex').toUpperCase()
    const order={_id:orderNo,orderNo,...key,productId,amountFen:item.priceFen,submittedAt,updatedAt:submittedAt,
      userSnapshot:{nickname:u.nickname,email:u.email,phone:u.phone||''},
      productSnapshot:{slug:productId,version:item.version,name:item.name,cover:item.cover,type:item.type,priceFen:item.priceFen,contents},
      channel,transactionIdRaw:transactionId,transactionIdNormalized:normalizeId(transactionId),buyerRemark,
      paymentStatus:'PENDING_REVIEW',deliveryStatus:'PENDING',simulation}
    try{
      await db.write([['orders',order],audit(u,'orders/submit',orderNo)],guards)
      return json(receipt(order))
    }catch(error){
      if(error.status!==409)throw error
      const retry=await findOrder(db,key)
      if(retry)return json(receipt(retry))
      if(!await db.get('orders',orderNo))throw error
    }
  }
  check(false,'暂时无法分配订单号，请重试',503)
}

async function detail(db,row,admin,support){
  const {transactionIdRaw,buyerRemark,productSnapshot,reviewedAt,paidAt,deliveredAt,rejectionReason,userSnapshot}=row
  const data={...summary(row),transactionIdRaw,buyerRemark,productSnapshot,reviewedAt,paidAt,deliveredAt,rejectionReason}
  if(!admin)return data
  const duplicate=await duplicateInfo(db,row)
  if(support)return {...data,...duplicate,transactionIdRaw:transactionIdRaw.length>6?'***'+transactionIdRaw.slice(-4):'***',buyerRemark:undefined,
    userSnapshot:{email:maskEmail(userSnapshot.email),phone:maskPhone(userSnapshot.phone)}}
  return {...data,...duplicate,userId:row.userId,userSnapshot,internalNotes:row.internalNotes,reviewedBy:row.reviewedBy}
}

async function review({db,u,body,json},row,action){
  check(u.role==='OWNER'||u.role==='ADMIN','无核款权限',403)
  check(row.paymentStatus==='PENDING_REVIEW' && row.deliveryStatus==='PENDING','订单已审核，请刷新查看',409)
  const approve=action==='approve'
  const internalNotes=str(body.internalNotes??'',1000)
  const rejectionReason=approve?'':str(body.rejectionReason??'',500,true)
  const reviewedAt=now()
  const paymentStatus=approve?'PAID':'REJECTED'
  const next={...row,paymentStatus,reviewedBy:u._id,reviewedAt,updatedAt:reviewedAt,
    internalNotes,rejectionReason,paidAt:approve?reviewedAt:null}
  const log=audit(u,'admin/orders/'+action,row.orderNo)
  Object.assign(log[1],{beforeStatus:row.paymentStatus,afterStatus:paymentStatus})
  try{
    await db.write([['orders',next],log],[['users',u._id,u.rev]])
  }catch(error){
    if(error.status!==409)throw error
    check(false,'订单已更新或该交易已核销，请刷新核对',409)
  }
  return json(receipt(next))
}

export async function orders(ctx){
  const {db,u,path,req,json}=ctx
  check(u,'请先登录',401)
  const admin=path.startsWith('admin/')
  if(admin)check(staff(u),'无管理权限',403)
  const route=admin?path.slice(6):path
  if(req.method==='GET' && route.startsWith('purchase/')){
    const {item,methods,simulation,email,phone}=await checkout(db,route.slice(9),u)
    return json({item,methods,simulation,email,phone})
  }
  if(req.method==='GET' && route==='orders/resources' && !admin)return json(await library(db,u._id))
  if(req.method==='GET' && route==='orders/revenue' && admin){
    check(u.role!=='SUPPORT','无查看收入权限',403)
    return json(await revenue(db))
  }
  if(route==='orders'){
    if(req.method==='GET')return json(await listOrders(db,req.url,admin?null:u._id))
    if(!admin && req.method==='POST')return submit(ctx)
  }
  const match=/^orders\/(ASMR\d{8}[A-F0-9]{12})(?:\/(approve|reject|delivery|deliver|revise-delivery))?$/.exec(route)
  check(match,'订单不存在',404)
  const row=await db.get('orders',match[1])
  check(row && (admin||row.userId===u._id),'订单不存在',404)
  if(['delivery','deliver','revise-delivery'].includes(match[2]))return delivery(ctx,row,admin,match[2])
  if(!match[2] && req.method==='GET')return json(await detail(db,row,admin,u.role==='SUPPORT'))
  check(admin && match[2] && req.method==='POST','不支持此操作',403)
  return review(ctx,row,match[2])
}
