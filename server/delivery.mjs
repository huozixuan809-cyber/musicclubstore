import {audit,check} from './db.mjs'
import {now,str} from './auth.mjs'
import {mediaRef} from './shop.mjs'

function entryFields(source){
  const {provider,groupName,groupNo,groupUrl,privateQrKey,instructions}=source
  return {provider,groupName,groupNo,groupUrl,privateQrKey,instructions}
}

function complete(row,record){
  const contents=row.productSnapshot.contents
  return row.paymentStatus==='PAID' && row.deliveryStatus==='DELIVERED' &&
    record?.userId===row.userId && record.orderId===row._id &&
    record.version===row.deliveryVersion && record.items?.length===contents.length &&
    record.items.every((item,i)=>item.id===contents[i].id && (item.groupNo||item.groupUrl||item.privateQrKey))
}

export async function authorizedDelivery(db,row,userId){
  if(!row || row.userId!==userId || row.deliveryStatus!=='DELIVERED')return null
  const record=await db.get('orderDeliveries',row._id)
  return complete(row,record)?record:null
}

function buyerView(row,record){
  const items=record.items.map(({privateQrKey,...item})=>({
    ...item,qr:privateQrKey?privateQrKey+'?order='+row.orderNo+'&v='+record.version:''
  }))
  return {orderNo:row.orderNo,name:row.productSnapshot.name,cover:row.productSnapshot.cover,
    deliveredAt:row.deliveredAt,updatedAt:record.updatedAt,version:record.version,items}
}

export async function library(db,userId){
  const filter={userId,paymentStatus:'PAID',deliveryStatus:'DELIVERED'}
  const rows=db.local
    ? (await db.list('orders')).filter(row=>row.userId===userId && row.deliveryStatus==='DELIVERED')
    : await db.orders.find(filter).toArray()
  rows.sort((a,b)=>b.deliveredAt.localeCompare(a.deliveredAt))
  const results=await Promise.all(rows.map(async row=>{
    const record=await authorizedDelivery(db,row,userId)
    return record?buyerView(row,record):null
  }))
  return {orders:results.filter(Boolean)}
}

async function preview(db,row){
  const items=await Promise.all(row.productSnapshot.contents.map(async({id,name})=>{
    const template=await db.get('deliveryResources',id)
    return {id,name,...entryFields(template||{provider:'百度网盘'})}
  }))
  return {version:0,items}
}

async function validateItem(db,source,expected){
  const {name,id}=expected
  check(source?.id===id,'请按购买清单核对「'+name+'」的交付内容')
  const groupNo=str(source.groupNo??'',100)
  const groupUrl=str(source.groupUrl??'',1000)
  check(!groupUrl || (URL.canParse(groupUrl) && new URL(groupUrl).protocol==='https:'),'「'+name+'」请填写 HTTPS 群链接')
  const privateQrKey=await mediaRef(db,source.privateQrKey,'delivery')
  check(groupNo||groupUrl||privateQrKey,'「'+name+'」缺少群号、群链接或入群二维码')
  return {id,name,provider:str(source.provider,50,true),groupName:str(source.groupName??'',80),
    groupNo,groupUrl,privateQrKey,instructions:str(source.instructions??'',2000)}
}

async function save({db,u,body,json},row,revise){
  const expectedStatus=revise?'DELIVERED':'PENDING'
  check(row.paymentStatus==='PAID' && row.deliveryStatus===expectedStatus,'订单状态已变化，请刷新后核对',409)
  const previous=revise?await authorizedDelivery(db,row,row.userId):null
  check(!revise||previous,'交付记录不可用',409)
  const version=previous?.version??0
  check(body.version===version,'交付内容已更新，请刷新后重新核对',409)
  const reason=revise?str(body.reason,500,true):''
  const contents=row.productSnapshot.contents
  check(Array.isArray(body.items) && contents.length>0,'请提交完整的合集清单')
  const ids=new Set(body.items.map(item=>item?.id))
  const missing=contents.filter(item=>!ids.has(item.id))
  check(!missing.length,'缺少交付项目：'+missing.map(item=>item.name).join('、'))
  check(body.items.length===contents.length,'交付清单与购买内容不一致')
  const items=await Promise.all(contents.map((item,index)=>validateItem(db,body.items[index],item)))
  const changed=items.filter((item,i)=>JSON.stringify(item)!==JSON.stringify(previous?.items[i]))
  check(changed.length,'请先修改需要维护的入口')
  const timestamp=now()
  const metadata={version:version+1,actorId:u._id,createdAt:timestamp,reason,changed:changed.map(item=>item.id)}
  const record={_id:row._id,orderId:row._id,userId:row.userId,rev:previous?.rev??0,
    version:metadata.version,items,deliveredAt:row.deliveredAt||timestamp,updatedAt:timestamp}
  const order={...row,deliveryStatus:'DELIVERED',deliveryVersion:record.version,
    deliveredBy:row.deliveredBy||u._id,deliveredAt:record.deliveredAt,updatedAt:timestamp}
  const log=audit(u,revise?'admin/orders/revise-delivery':'admin/orders/deliver',row.orderNo)
  Object.assign(log[1],metadata,{beforeStatus:row.deliveryStatus,afterStatus:'DELIVERED'})
  const snapshot={_id:row._id+':'+record.version,orderId:row._id,...metadata,items}
  try{
    await db.write([['orders',order],['orderDeliveries',record],['deliveryVersions',snapshot],log],
      [['users',u._id,u.rev]])
  }catch(error){
    if(error.status!==409)throw error
    check(false,'订单或权限已更新，请刷新后核对发货状态',409)
  }
  return json({orderNo:row.orderNo,version:record.version,deliveredAt:record.deliveredAt})
}

export async function delivery(ctx,row,admin,action){
  const {db,u,req,json}=ctx
  if(admin)check(['OWNER','ADMIN'].includes(u.role),'无交付权限',403)
  if(action==='delivery' && req.method==='GET'){
    if(admin && row.paymentStatus==='PAID' && row.deliveryStatus==='PENDING')return json(await preview(db,row))
    const record=await authorizedDelivery(db,row,admin?row.userId:u._id)
    check(record,'暂无交付内容',404)
    if(!admin)return json(buyerView(row,record))
    const history=db.local
      ? (await db.list('deliveryVersions')).filter(v=>v.orderId===row._id)
      : await db.deliveryVersions.find({orderId:row._id},{projection:{items:0}}).toArray()
    return json({items:record.items,version:record.version,
      history:history.map(({version,createdAt,reason,actorId,changed})=>({version,createdAt,reason,actorId,changed}))
        .sort((a,b)=>b.version-a.version)})
  }
  check(admin && req.method==='POST' && ['deliver','revise-delivery'].includes(action),'无交付权限',403)
  return save(ctx,row,action==='revise-delivery')
}
