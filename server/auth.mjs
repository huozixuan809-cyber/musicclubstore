import {randomBytes, randomUUID, createHash, scrypt, timingSafeEqual} from 'node:crypto'
import {promisify} from 'node:util'
import {appendFileSync} from 'node:fs'
import {check,audit} from './db.mjs'
const derive=promisify(scrypt)
const secret=()=>randomBytes(32).toString('hex')
export const hash=s=>createHash('sha256').update(s).digest('hex')
export const now=()=>new Date().toISOString()
export function str(v,max=200,required=false){
  check(typeof v==='string' && v.length<=max && (!required||v.trim()) && !/[\x00-\x08\x0b\x0c\x0e-\x1f]/.test(v),'请检查必填项、长度和格式')
  return v.trim()
}
export function emailOf(v){
  const email=str(v,254,true).toLowerCase()
  check(/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(email),'请输入有效邮箱')
  return email
}
async function password(input,salt=secret()){
  check(typeof input==='string' && input.length>=10 && input.length<=128,'密码长度为 10 至 128 位')
  const key=await derive(input,salt,64,{N:32768,r:8,p:3,maxmem:64*1024*1024})
  return salt+':'+key.toString('hex')
}
export const profile=u=>({id:u._id,email:u.email,nickname:u.nickname,phone:u.phone||'',avatar:u.avatar||'',role:u.role,verified:!!u.verifiedAt,pendingEmail:u.pendingEmail||'',disabled:u.disabled})
export const cookieName='musicclub_session'
const cookie=(v,seconds,secure)=>cookieName+'='+v+'; HttpOnly; Path=/; SameSite=Lax; Max-Age='+seconds+(secure?'; Secure':'')
export async function current(db,request){
  const token=request.headers.get('cookie')?.match(/(?:^|;\s*)musicclub_session=([a-f0-9]{64})(?:;|$)/)?.[1]
  const session=token?await db.get('sessions',hash(token)):null
  if(!session || +new Date(session.expiresAt)<=Date.now())return {}
  const u=await db.get('users',session.userId)
  return u && !u.disabled && u.epoch===session.epoch?{u,session}:{}
}
export async function limit(db,key,max=10){
  const id=hash(key+':'+Math.floor(Date.now()/600000))
  for(let attempt=0;attempt<8;attempt++){
    const doc=await db.get('limits',id)||{_id:id,count:0,expiresAt:new Date(Date.now()+1200000)}
    check(++doc.count<=max,'操作太频繁，请稍后再试',429)
    try{return await db.write([['limits',doc]])}
    catch(error){if(error.status!==409 || attempt===7)throw error}
  }
}
async function send(db,u,kind,origin,to=u.email){
  const token=secret(),reset=kind==='reset'
  const link=origin+'/'+(reset?'reset-password':'verify-email')+'#'+u._id+'.'+token
  const text=(reset?'请重设密码':'请验证邮箱')+'（30 分钟内有效）\n'+link+'\n如非本人操作，请忽略此邮件。'
  const key=process.env.EMAIL_PROVIDER_API_KEY
  if(db.local){
    appendFileSync(db.dir+'/mailbox.txt',to+'\n'+text+'\n\n',{mode:0o600})
  }else{
    check(key && process.env.EMAIL_FROM,'尚未配置验证邮件服务',503)
    const response=await fetch('https://api.resend.com/emails',{method:'POST',headers:{Authorization:'Bearer '+key,'Content-Type':'application/json'},body:JSON.stringify({from:process.env.EMAIL_FROM,to:[to],subject:'萱萱音声工作室 · '+(reset?'重设密码':'验证邮箱'),text}),signal:AbortSignal.timeout(10000)})
    check(response.ok,'邮件发送失败，请稍后重试',503)
  }
  u[kind]={digest:hash(token),until:Date.now()+1800000,to}
}
export async function userByEmail(db,email){
  return db.byEmail?db.byEmail(email):(await db.list('users')).find(u=>u.email===email)
}
export async function accounts(ctx){
  const {db,req,path,body:b,u,session,origin,json}=ctx
  const secure=origin.startsWith('https:')
  if(path==='users/me' && req.method==='GET')return json(u?profile(u):null)
  if(path==='auth/logout'){
    if(session)await db.write([['sessions',{...session,expiresAt:new Date(0)}]])
    return json({},cookie('',0,secure))
  }
  if(['auth/login','auth/register','auth/forgot-password'].includes(path)){
    const email=emailOf(b.email)
    await limit(db,path+':'+email,path==='auth/login'?10:4)
    const user=await userByEmail(db,email)
    if(path==='auth/register'){
      check(b.agree===true,'请阅读并同意用户协议和隐私政策')
      check(!user,'该邮箱已注册，请登录或找回密码',409)
      check(b.password===b.confirm,'两次输入的密码不一致')
      const record={_id:randomUUID(),email,nickname:'新用户',passwordHash:await password(b.password),role:'USER',disabled:false,epoch:0,createdAt:now(),agreedAt:now()}
      await send(db,record,'verify',origin)
      await db.write([['users',record]])
      return json({message:'注册成功，请查收验证邮件后登录。'})
    }
    if(path==='auth/forgot-password'){
      if(user && !user.disabled){
        await send(db,user,'reset',origin)
        await db.write([['users',user]])
      }
      return json({message:'若邮箱已注册，将收到重置链接。'})
    }
    const actual=await password(b.password,user?.passwordHash.split(':')[0])
    check(user && !user.disabled && timingSafeEqual(Buffer.from(actual),Buffer.from(user.passwordHash)),'邮箱或密码错误，或账户不可用',401)
    const token=secret(),ttl=7*86400
    await db.write([['sessions',{_id:hash(token),userId:user._id,epoch:user.epoch,expiresAt:new Date(Date.now()+ttl*1000)}]])
    return json(profile(user),cookie(token,ttl,secure))
  }
  if(path==='auth/verify-email'||path==='auth/reset-password'){
    const reset=path==='auth/reset-password'
    const [id,token]=str(b.token,110,true).split('.')
    check(/^[a-f0-9-]{36}$/.test(id)&&token,'链接无效')
    const user=await db.get('users',id)
    const code=user?.[reset?'reset':'verify']
    check(user && !user.disabled && code && code.until>Date.now() && code.digest===hash(token),'链接无效或已过期，请重新申请')
    if(reset){
      check(b.password===b.confirm,'两次输入的密码不一致')
      user.passwordHash=await password(b.password)
      delete user.verify
      delete user.pendingEmail
    }else{
      user.email=code.to
      user.verifiedAt=now()
      delete user.pendingEmail
      delete user.verify
    }
    delete user.reset
    user.epoch++
    await db.write([['users',user]])
    return json({message:reset?'密码已重置，请重新登录。':'邮箱已验证，请重新登录。'})
  }
  check(u,'请先登录',401)
  if(path==='auth/resend'){
    check(!u.verifiedAt||u.pendingEmail,'邮箱已完成验证')
    await limit(db,'resend:'+u._id,4)
    await send(db,u,'verify',origin,u.pendingEmail||u.email)
    await db.write([['users',u]])
    return json({message:'验证邮件已发送'})
  }
  check(path==='users/me' && req.method==='PATCH','请求不存在',404)
  u.nickname=str(b.nickname,30,true)
  const phone=str(b.phone||'',22)
  check(!phone||/^\+?\d{7,20}$/.test(phone),'手机号格式不正确')
  if(phone)u.phone=phone
  else delete u.phone
  if(b.avatar){
    const media=await db.get('media',str(b.avatar,64))
    check(media?.owner===u._id && media.kind==='avatar','头像无效')
    u.avatar=media._id
  }
  const next=emailOf(b.email)
  if(next!==u.email && next!==u.pendingEmail){
    check(await password(b.password,u.passwordHash.split(':')[0])===u.passwordHash,'更换邮箱需要正确的当前密码')
    await limit(db,'change:'+u._id,4)
    check(!await userByEmail(db,next),'该邮箱已被使用')
    await send(db,u,'verify',origin,next)
    u.pendingEmail=next
  }
  await db.write([['users',u]])
  return json(profile(u))
}

export async function makeOwner(db,email){
  const user=await userByEmail(db,emailOf(email))
  check(user?.verifiedAt && !user.disabled,'请先注册并验证该邮箱')
  check(!(await db.list('users')).some(row=>row.role==='OWNER'),'已有站主，禁止重复初始化')
  user.role='OWNER';user.epoch++
  await db.write([['system',{_id:'firstOwner',userId:user._id}],['users',user],audit(user,'init-owner',user._id)])
}
