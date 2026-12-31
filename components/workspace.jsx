"use client"
import {useEffect,useState} from "react"
import {ArrowLeft,AudioLines,LogOut,ShieldCheck} from "lucide-react"
import {api} from "./client"
import {Purchase,Orders} from "./orders"
import {Library} from "./delivery"
import Admin from "./admin"

const labels={login:"登录",register:"创建账号","forgot-password":"找回密码","reset-password":"重设密码","verify-email":"验证邮箱"}
import {ImageField} from "./image-field"
function Auth({screen,site,demo}){
  const [message,set]=useState("")
  const [busy,wait]=useState(false)
  const [done,finish]=useState(false)
  const verify=screen==="verify-email",register=screen==="register",reset=screen==="reset-password",login=screen==="login"
  async function submit(e){
    e.preventDefault()
    if(busy)return
    const data=Object.fromEntries(new FormData(e.currentTarget))
    data.agree=data.agree==="on"
    if(reset||verify)data.token=location.hash.slice(1)
    wait(true)
    try{
      const result=await api("auth/"+screen,data)
      if(login){
        const next=new URLSearchParams(location.search).get("next")
        const allowed=/^\/(?:purchase\/[a-z0-9_-]{1,80}|account\/resources|account\/orders(?:\/ASMR[0-9A-F]{20})?)$/
        if(allowed.test(next))location.assign(next)
        else if(["admin","/admin"].includes(next) && result.verified && result.role!=="USER")location.assign("/admin")
        else location.assign(next==="orders"?"/account/orders":"/account")
      }else{set(result.message);finish(true)}
    }catch(err){set(err.message)}finally{wait(false)}
  }
  return <div className="auth-box panel">
    <AudioLines size={38}/><h1>{labels[screen]}</h1>
    {verify&&<p>请确认这是你本人发起的邮箱验证。验证后请重新登录。</p>}
    {!done&&<form onSubmit={submit}>
      {!verify&&!reset&&<label>邮箱<input name="email" type="email" autoComplete="email" required placeholder="name@example.com"/></label>}
      {(login||register||reset)&&<label>{reset?"新密码":"密码"}<input type="password" autoComplete={login?"current-password":"new-password"} name="password" minLength={10} maxLength={128} required placeholder="10 至 128 位"/></label>}
      {(register||reset)&&<label>再次输入密码<input type="password" autoComplete="new-password" name="confirm" required/></label>}
      {register&&<>
        <details><summary>用户协议与隐私政策</summary><p>{site.terms}</p><p>{site.privacy}</p></details>
        <label className="check"><input name="agree" type="checkbox" required/>我已阅读并同意用户协议和隐私政策</label>
      </>}
      <button disabled={busy} className="cta">{busy?"处理中…":screen==="forgot-password"?"发送重置链接":labels[screen]}</button>
    </form>}
    {message&&<p className="notice" role="status">{message}</p>}
    <div className="row">{login?<><a href="/register">注册账号</a><a href="/forgot-password">忘记密码？</a></>:<a href="/login">返回登录</a>}</div>
    {demo&&!login&&<p className="hint">本地测试邮件保存在项目的 .musicclub-local/mailbox.txt，仅使用测试资料。</p>}
  </div>
}
function Profile({me,update,demo}){
  const [avatar,setAvatar]=useState(me.avatar)
  const [msg,set]=useState("")
  async function save(e){
    e.preventDefault()
    const form=e.currentTarget
    try{
      const user=await api("users/me",{...Object.fromEntries(new FormData(form)),avatar},"PATCH")
      update(user)
      form.elements.namedItem('password').value=''
      set(user.pendingEmail?"请验证新邮箱。验证前仍使用原邮箱登录。":"资料已保存")
    }catch(err){set(err.message)}
  }
  async function resend(){
    try{set((await api("auth/resend",{})).message)}catch(e){set(e.message)}
  }
  return <div className="account">
    <div className="row heading"><h1>个人中心</h1>{me.role!=="USER"&&me.verified&&<a className="cta" href="/admin"><ShieldCheck size={18}/>管理后台</a>}</div>
    <div className="panel">
      <h2>我的资料</h2><p>{me.email} · {me.verified?"已验证":"未验证"}</p>
      {me.pendingEmail&&<p>等待验证新邮箱 {me.pendingEmail}</p>}
      {(!me.verified||me.pendingEmail)&&<><button className="link" onClick={resend}>重新发送验证邮件</button>{demo&&<p>本地测试收件箱位于 .musicclub-local/mailbox.txt</p>}</>}
      <form onSubmit={save}>
        <ImageField kind="avatar" title="更换头像" value={avatar} onChange={setAvatar}/>
        <div className="pair">
          <label>昵称<input name="nickname" defaultValue={me.nickname} required maxLength={30}/></label>
          <label>手机号（选填）<input type="tel" name="phone" defaultValue={me.phone}/></label>
          <label>邮箱<input name="email" type="email" defaultValue={me.pendingEmail||me.email} required/></label>
          <label>当前密码（更换邮箱时填写）<input name="password" type="password" autoComplete="current-password"/></label>
        </div>
        <button className="cta">保存资料</button>
      </form>
      <p className="notice" role="status">{msg}</p>
    </div>
    <div className="pair" id="orders"><div className="panel"><h2>我的订单</h2><a className="link" href="/account/orders">查看订单与审核进度 →</a></div><div className="panel"><h2>我的资源</h2><a className="link" href="/account/resources">查看网盘群入口 →</a></div></div>
  </div>
}
export default function Workspace({screen,site,demo,identifier=""}){
  const [me,update]=useState(null),[error,set]=useState("")
  const auth=!!labels[screen]
  useEffect(()=>{
    if(!auth)api("users/me").then(u=>{if(!u)location.replace("/login?next="+encodeURIComponent(location.pathname));else update(u)}).catch(e=>set(e.message))
  },[auth,screen])
  return <div className="workspace">
    <header><div className="wrap row">
      <a href="/" className="brand"><AudioLines/>{site.brand}</a>
      {me?<div className="actions"><a href="/account">{me.nickname}</a><button onClick={async()=>{try{await api("auth/logout",{});location.replace("/")}catch(e){set(e.message)}}}><LogOut size={17}/>退出</button></div>:<a href="/"><ArrowLeft size={16}/>返回首页</a>}
    </div></header>
    <main className="wrap">
      {error&&<p role="alert">{error}</p>}
      {auth?<Auth screen={screen} site={site} demo={demo}/>:!me?<p>正在读取账户…</p>:screen==="purchase"?<Purchase slug={identifier} site={site} me={me}/>:
        screen==="account/resources"?<Library/>:
        screen==="orders"?<Orders initialOrder={identifier} site={site}/>:
        screen==="admin"?<Admin me={me}/>:<Profile me={me} update={update} demo={demo}/>}
    </main>
  </div>
}
