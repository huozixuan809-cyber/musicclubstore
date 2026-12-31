import {check} from './db.mjs'
import {str} from './auth.mjs'

export const normalizeId=value=>value.normalize('NFKC').replace(/\s/g,'').toUpperCase()
export const shanghaiDate=(date=new Date())=>new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Shanghai'}).format(date)

function midnight(value){
  const date=new Date(value+'T00:00:00+08:00')
  check(/^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(+date) && shanghaiDate(date)===value,'日期无效')
  return date
}

export async function orderStats(db){
  const today=midnight(shanghaiDate()).toISOString()
  const totals={today:0,pending:0,waiting:0,delivered:0,paidFen:0}
  if(db.local){
    for(const row of await db.list('orders')){
      if(row.submittedAt>=today)totals.today++
      if(row.paymentStatus==='PENDING_REVIEW')totals.pending++
      if(row.paymentStatus==='PAID'){
        totals.paidFen+=row.amountFen
        if(row.deliveryStatus==='PENDING')totals.waiting++
        else totals.delivered++
      }
    }
    return totals
  }
  const count=condition=>({$sum:{$cond:[condition,1,0]}})
  const paid={$eq:['$paymentStatus','PAID']}
  const [result]=await db.orders.aggregate([{$group:{
    _id:null,today:count({$gte:['$submittedAt',today]}),
    pending:count({$eq:['$paymentStatus','PENDING_REVIEW']}),
    waiting:count({$and:[paid,{$eq:['$deliveryStatus','PENDING']}]}),
    delivered:count({$eq:['$deliveryStatus','DELIVERED']}),
    paidFen:{$sum:{$cond:[paid,'$amountFen',0]}}
  }}]).toArray()
  return result||totals
}

export async function findOrder(db,filter){
  if(!db.local)return db.orders.findOne(filter)
  return (await db.list('orders')).find(row=>Object.entries(filter).every(([key,value])=>row[key]===value))
}

export function receipt(row){
  const {orderNo,submittedAt,paymentStatus,deliveryStatus}=row
  return {orderNo,submittedAt,paymentStatus,deliveryStatus}
}

export function summary(row){
  const {amountFen,channel,productSnapshot,simulation}=row
  return {...receipt(row),amountFen,channel,simulation,name:productSnapshot.name,cover:productSnapshot.cover}
}

export async function duplicateInfo(db,row){
  const filter={channel:row.channel,transactionIdNormalized:row.transactionIdNormalized}
  const others=db.local
    ? (await db.list('orders')).filter(r=>r._id!==row._id && r.channel===filter.channel && r.transactionIdNormalized===filter.transactionIdNormalized)
    : await db.orders.find({...filter,_id:{$ne:row._id}},{projection:{paymentStatus:1}}).toArray()
  return {duplicate:others.length>0,alreadyPaid:others.some(r=>r.paymentStatus==='PAID')}
}

export async function listOrders(db,url,userId){
  const params=new URL(url).searchParams
  const page=Number(params.get('page')||1),size=12
  check(Number.isSafeInteger(page)&&page>0&&page<=1000000,'页码无效')
  const filters={}
  if(userId)filters.userId=userId
  for(const key of ['paymentStatus','deliveryStatus','channel','productId']){
    if(params.get(key))filters[key]=str(params.get(key),100,true)
  }
  const from=params.get('from'),to=params.get('to')
  const start=from?midnight(from).toISOString():''
  const end=to?new Date(+midnight(to)+86400000).toISOString():''
  check(!end||end>start,'结束日期不能早于开始日期')
  const q=userId?'':str(params.get('q')||'',254)
  const search={orderNo:q.toUpperCase(),transactionIdNormalized:normalizeId(q),userId:q,
    'userSnapshot.email':q.toLowerCase(),'userSnapshot.phone':q}
  const skip=(page-1)*size
  let items,total
  if(db.local){
    const rows=(await db.list('orders')).filter(row=>
      Object.entries(filters).every(([key,value])=>row[key]===value) &&
      row.submittedAt>=start && (!end||row.submittedAt<end) &&
      (!q||Object.entries(search).some(([key,value])=>key.split('.').reduce((obj,k)=>obj[k],row)===value)))
    rows.sort((a,b)=>b.submittedAt.localeCompare(a.submittedAt)||b.orderNo.localeCompare(a.orderNo))
    total=rows.length
    items=rows.slice(skip,skip+size)
  }else{
    if(start||end)filters.submittedAt={...(start&&{$gte:start}),...(end&&{$lt:end})}
    if(q)filters.$or=Object.entries(search).map(([key,value])=>({[key]:value}))
    ;[items,total]=await Promise.all([
      db.orders.find(filters).sort({submittedAt:-1,orderNo:-1}).skip(skip).limit(size).toArray(),
      db.orders.countDocuments(filters)
    ])
  }
  const results=await Promise.all(items.map(async row=>userId?summary(row):
    {...summary(row),...await duplicateInfo(db,row)}))
  return {items:results,total,page,pages:Math.ceil(total/size)}
}

export async function revenue(db){
  const products=await db.list('products')
  const totals=new Map(products.map(p=>[p.slug,{id:p.slug,name:p.name,cover:p.cover,count:0,paidFen:0,testFen:0}]))
  const rows=db.local
    ? (await db.list('orders')).filter(row=>row.paymentStatus==='PAID')
    : await db.orders.aggregate([
      {$match:{paymentStatus:'PAID'}},
      {$group:{_id:{id:'$productId',test:'$simulation'},amountFen:{$sum:'$amountFen'},
        count:{$sum:1},productSnapshot:{$first:'$productSnapshot'}}},
      {$project:{productId:'$_id.id',simulation:'$_id.test',amountFen:1,count:1,productSnapshot:1}}
    ]).toArray()
  for(const row of rows){
    const id=row.productId
    if(!totals.has(id)){
      const {name,cover}=row.productSnapshot
      totals.set(id,{id,name,cover,count:0,paidFen:0,testFen:0})
    }
    const item=totals.get(id)
    item.count+=row.count??1
    item.paidFen+=row.amountFen
    if(row.simulation)item.testFen+=row.amountFen
  }
  return {items:[...totals.values()].sort((a,b)=>b.paidFen-a.paidFen)}
}
