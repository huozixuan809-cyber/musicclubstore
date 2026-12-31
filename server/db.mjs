import {mkdirSync, readFileSync, writeFileSync, renameSync, rmSync} from 'node:fs'
import {resolve} from 'node:path'
import {randomUUID} from 'node:crypto'

export class Problem extends Error {
  constructor(message, status=400) {super(message);this.status=status}
}
export function check(ok, message, status) {
  if (!ok) throw new Problem(message,status)
}
export function databaseName(env=process.env) {
  const stage=env.VERCEL_ENV || (env.NODE_ENV==='production'?'production':'development')
  const name={development:'musicclubstore_dev',preview:'musicclubstore_preview',production:'musicclubstore',test:'musicclubstore_test'}[stage]
  check(name && name===env.MONGODB_DB_NAME,'数据库名称与 musicclubstore 环境不匹配，已阻止连接',503)
  const path=env.MONGODB_URI?.split('?')[0].split('/').slice(3).join('/')
  check(!path || path===name,'连接地址不能指向其他项目的数据库',503)
  return name
}

const conflict=()=>new Problem('数据已更新或邮箱、手机号已被占用，请刷新后重试',409)
export function localDB(dir=resolve('.musicclub-local')) {
  mkdirSync(dir,{recursive:true,mode:0o700})
  const file=resolve(dir,'store.json')
  function read(){
    try{return JSON.parse(readFileSync(file,'utf8'))}
    catch(e){if(e.code==='ENOENT')return {};throw e}
  }
  return {
    local:true,dir,
    async get(table,id){return read()[table]?.[id]??null},
    async list(table){return Object.values(read()[table]||{})},
    async write(changes, guards=[]){
      const lock=file+'.lock'
      try{mkdirSync(lock)}catch{throw conflict()}
      try{
        const data=read()
        for(const [table,id,rev] of guards){
          check((data[table]?.[id]?.rev??0)===rev,'登记条件已变化，请勿重复付款，请联系站主核对',409)
        }
        for(const [table,doc] of changes){
          const rows=data[table]??={}
          if((rows[doc._id]?.rev??0)!==(doc.rev??0)) throw conflict()
          if(table==='users' && Object.values(rows).some(u=>u._id!==doc._id && (u.email===doc.email || (doc.phone && u.phone===doc.phone))))throw conflict()
          if(table==='orders'){
            for(const other of Object.values(rows)){
              if(other._id===doc._id)continue
              if(other.orderNo===doc.orderNo || (other.userId===doc.userId && other.idempotencyKey===doc.idempotencyKey))throw conflict()
              if(doc.paymentStatus==='PAID' && other.paymentStatus==='PAID' &&
                 doc.channel===other.channel && doc.transactionIdNormalized===other.transactionIdNormalized)throw conflict()
            }
          }
          rows[doc._id]={...doc,rev:(doc.rev??0)+1}
        }
        for(const table of ['limits','sessions'])for(const row of Object.values(data[table]||{})){
          if(+new Date(row.expiresAt)<Date.now())delete data[table][row._id]
        }
        const tmp=file+'.'+randomUUID()
        writeFileSync(tmp,JSON.stringify(data),{mode:0o600})
        renameSync(tmp,file)
      }finally{rmSync(lock,{recursive:true})}
    }
  }
}

async function connect(){
  if(!process.env.MONGODB_URI){
    check(process.env.NODE_ENV!=='production' && !process.env.VERCEL && !process.env.VERCEL_ENV,'缺少本站专用数据库配置',503)
    return localDB()
  }
  const name=databaseName()
  const {MongoClient}=await import('mongodb')
  const client=new MongoClient(process.env.MONGODB_URI)
  const db=client.db(name)
  await Promise.all([
    db.collection('orderDeliveries').createIndex({orderId:1},{unique:true}),
    db.collection('deliveryVersions').createIndex({orderId:1,version:1},{unique:true}),
    db.collection('orders').createIndexes([
      {key:{orderNo:1},unique:true},
      {key:{userId:1,idempotencyKey:1},unique:true},
      {key:{userId:1,submittedAt:-1}},
      {key:{paymentStatus:1,deliveryStatus:1,submittedAt:-1}},
      {key:{transactionIdNormalized:1,channel:1}},
      {key:{'userSnapshot.email':1}},
      {key:{'userSnapshot.phone':1}},
      {key:{submittedAt:-1,orderNo:-1}},
      {name:'confirmed_transaction',key:{channel:1,transactionIdNormalized:1},unique:true,partialFilterExpression:{paymentStatus:'PAID'}}
    ]),
    db.collection('users').createIndex({email:1},{unique:true}),
    db.collection('users').createIndex({phone:1},{unique:true,partialFilterExpression:{phone:{$type:'string'}}}),
    ...['limits','sessions'].map(t=>db.collection(t).createIndex({expiresAt:1},{expireAfterSeconds:0}))
  ])
  return {
    local:false,deliveryVersions:db.collection('deliveryVersions'),orders:db.collection('orders'),close:()=>client.close(),
    byEmail:email=>db.collection("users").findOne({email}),
    get:(table,id)=>db.collection(table).findOne({_id:id}),
    list:table=>db.collection(table).find().toArray(),
    async write(changes, guards=[]){
      try{
        await client.withSession(session=>session.withTransaction(async()=>{
          for(const [table,id,rev] of guards){
            const row=await db.collection(table).findOne({_id:id},{session,projection:{rev:1}})
            check((row?.rev??0)===rev,'登记条件已变化，请勿重复付款，请联系站主核对',409)
          }
          for(const [table,doc] of changes){
            const next={...doc,rev:(doc.rev??0)+1}
            if(!doc.rev)await db.collection(table).insertOne(next,{session})
            else {
              const res=await db.collection(table).replaceOne({_id:doc._id,rev:doc.rev},next,{session})
              if(!res.matchedCount)throw conflict()
            }
          }
        }))
      }catch(e){if(e.code===11000)throw conflict();throw e}
    }
  }
}
let singleton
export const storage=()=>singleton??=connect()
export function audit(actor,action,targetId){
  return ['operationLogs',{_id:randomUUID(),actorId:actor._id,action,targetId,createdAt:new Date().toISOString()}]
}
