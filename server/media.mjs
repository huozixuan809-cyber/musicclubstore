import {randomUUID} from 'node:crypto'
import {check} from './db.mjs'
import {authorizedDelivery} from './delivery.mjs'
import {staff} from './shop.mjs'
import {limit} from './auth.mjs'
async function bucket(id,body){
  const {S3Client,PutObjectCommand,GetObjectCommand}=await import('@aws-sdk/client-s3')
  const env=process.env
  const client=new S3Client({region:'auto',endpoint:env.STORAGE_ENDPOINT,credentials:{accessKeyId:env.STORAGE_ACCESS_KEY,secretAccessKey:env.STORAGE_SECRET_KEY}})
  const options={Bucket:env.STORAGE_BUCKET,Key:'musicclubstore/'+env.MONGODB_DB_NAME+'/'+id}
  if(body)return client.send(new PutObjectCommand({...options,Body:body,ContentType:'image/webp'}))
  const data=await client.send(new GetObjectCommand(options))
  return data.Body.transformToByteArray()
}
export async function upload({db,u,req,json}){
  check(u,'请先登录',401)
  const kind=req.headers.get('x-image-kind')
  check(kind==='avatar' || (staff(u) && (u.role==='OWNER'||u.role==='ADMIN') && (['public','delivery'].includes(kind)||kind==='payment'&&u.role==='OWNER')),'无上传权限',403)
  await limit(db,'upload:'+u._id,30)
  const bytes=Number(req.headers.get('content-length'))
  check(bytes>0&&bytes<=4*1024*1024,'请上传 4 MB 以内的图片')
  const data=Buffer.from(await req.arrayBuffer())
  check(data.length===bytes,'图片大小不符')
  const {default:sharp}=await import('sharp')
  let out
  try{
    const image=sharp(data,{limitInputPixels:25000000})
    const meta=await image.metadata()
    check(['jpeg','png','webp'].includes(meta.format)&&!meta.pages,'图片格式无效')
    const width=kind==='avatar'?320:2200
    out=await image.rotate().resize(width,width,{fit:'inside',withoutEnlargement:true}).webp({quality:90}).toBuffer()
  }catch{check(false,'请上传有效的 JPG、PNG 或 WebP 静态图片')}
  const id=randomUUID(),row={_id:id,kind,owner:u._id}
  if(!db.local && process.env.STORAGE_PROVIDER==='r2'){await bucket(id,out);row.r2=true}
  else row.content=out.toString('base64')
  await db.write([['media',row]])
  return json({id,url:'/api/v1/media/'+id})
}
export async function image({db,u,path,req}){
  const row=await db.get('media',path.slice(6))
  let payment=false
  if(row?.kind==='payment' && u?.verifiedAt){
    const settings=await db.get('siteSettings','main')
    payment=[settings?.alipay,settings?.wechat].some(pay=>pay?.enabled && pay.qr==='/api/v1/'+path)
  }
  let delivered=false
  if(row?.kind==='delivery' && u){
    const params=new URL(req.url).searchParams
    const orderNo=params.get('order')
    if(orderNo){
      const order=await db.get('orders',orderNo)
      const record=await authorizedDelivery(db,order,u._id)
      delivered=record && String(record.version)===params.get('v') &&
        record.items.some(item=>item.privateQrKey==='/api/v1/'+path)
    }
  }
  check(row && (delivered || payment || row.kind==='public' || (row.kind==='avatar' && row.owner===u?._id) ||
    (staff(u)&&(u.role==='OWNER'||(u.role==='ADMIN' && row.kind==='delivery')))),'图片不存在',404)
  return new Response(row.r2?await bucket(row._id):Buffer.from(row.content,'base64'),{headers:{
    'Content-Type':'image/webp','Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'}})
}
