"use client"
import {useEffect, useRef, useState} from "react"
import {ArrowRight, ArrowUpRight, ChevronRight, X, Megaphone, Search, Sparkles, Layers, ReceiptText, UserRound, Headphones, LayoutGrid, CheckCircle2, ClipboardList, QrCode, PackageOpen, ChevronDown, Menu, ArrowLeft} from "lucide-react"
import {defaults} from "../lib/site"
import {api} from "./client"
import {filterWorks, price, type Catalog, type Work} from "../lib/catalog"

type Props = {catalog: Catalog & {demo:boolean;showcase?:boolean;site:typeof defaults}; page:"home"|"list"|"detail"; slug?:string}
type Topic = "关于我"|"用户协议"|"隐私政策"|"版权声明"
function Mark(){
  return <svg width="36" height="36" viewBox="0 0 40 40" fill="none" aria-hidden="true">
    <path d="M24 3A17 17 0 1 0 37 25C27 39 5 29 11 13Q14 5 24 3" fill="currentColor"/>
    <path d="M16 18v4m4-8v12m4-16v19m4-14v10m4-7v4" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round"/>
    <path d="m34 1 1.5 4.5L40 7l-4.5 1.5L34 13l-1.5-4.5L28 7l4.5-1.5Z" fill="#ffe1ac"/>
  </svg>
}
function Brand({site}:{site:typeof defaults}){return <a className="brand" href="/"><Mark/>{site.brand}</a>}
function Cards({works}:{works:Work[]}){
  return <div className="grid">{works.map(p=><a className="card" key={p.slug} href={"/products/"+encodeURIComponent(p.slug)}>
    <div className="pic"><img src={p.cover} alt=""/><span className="tag">{p.type==="BUNDLE"?<><Layers/>组合套餐</>:<><Headphones/>单合集</>}</span></div>
    <div className="card-body"><h3>{p.name}</h3><p>{p.summary}</p>
      <div className="row"><strong>{price(p.priceFen)}</strong><ArrowUpRight size={18}/></div>
    </div>
  </a>)}</div>
}
function Browse({catalog}:{catalog:Catalog}){
  const [term,search]=useState("")
  const [category,choose]=useState("")
  const [sort,order]=useState("")
  const works=filterWorks(catalog.items,term,category,sort)
  return <section id="works">
    <div className="row tools">
      <h2><LayoutGrid/>全部作品</h2>
      <div className="filters">
        <label><Search/><input aria-label="搜索作品" type="search" value={term} placeholder="搜索作品" onChange={e=>search(e.target.value)}/></label>
        <label><select aria-label="作品排序" value={sort} onChange={e=>order(e.target.value)}>
          <option value="">默认排序</option><option value="featured">仅看精选</option><option value="asc">价格从低到高</option><option value="desc">价格从高到低</option>
        </select><ChevronDown/></label>
      </div>
    </div>
    <div className="tabs">{["",...catalog.categories.map(c=>c.name)].map(c=><button aria-pressed={category===c} key={c} onClick={()=>choose(c)}>{c||"全部"}</button>)}</div>
    {works.length?<Cards works={works}/>:<div className="empty" role="status">{catalog.items.length?<><p>没有符合条件的作品</p><button onClick={()=>{search("");choose("");order("")}}>清空筛选</button></>:"暂时没有上架的作品"}</div>}
  </section>
}
function Detail({p,site,showcase}:{p:Work;site:typeof defaults;showcase?:boolean}){
  return <article>
    <a className="more" href="/products"><ArrowLeft/>全部作品</a>
    <div className="detail">
      <img src={p.cover} alt={p.name+"封面"}/>
      <div><small>{p.category}　/　{p.type==="SINGLE"?"单合集":"组合套餐"}</small>
      <h1>{p.name}</h1><p>{p.description}</p><strong>{price(p.priceFen)}</strong>
      {showcase?<p>预览期间暂未开放购买，请勿转账。</p>:
        <a className="cta" href={"/purchase/"+p.slug}>立即购买<ArrowRight size={17}/></a>}
      <p className="hint">提交交易单号后，站主会人工核款并单独发货。</p></div>
    </div>
    <section><h2><Layers/>包含 {p.contents.length} 个合集</h2>
      <div className="lines">{p.contents.map((c,i)=><div key={i}><b>{String(i+1).padStart(2,"0")}</b><div><h3>{c.name}</h3><p>{c.summary}</p></div></div>)}</div>
    </section>
    <section><h2><ClipboardList/>购买须知</h2>
      <div className="notes"><p>{site.notices}</p>
      <p>请保留支付账单和站内订单号。遇到群码失效或无法入群时，请凭站内订单号联系站主，勿重复付款。</p>
      <p>{site.copyright}</p></div>
    </section>
  </article>
}
function Announcement({site}:{site:typeof defaults}){
  const [closed,close]=useState(false)
  useEffect(()=>{try{close(sessionStorage.getItem("notice")===site.announcement)}catch{}},[site.announcement])
  if(closed || !site.announcement) return null
  return <aside><Megaphone size={18}/><span>{site.announcement}</span><button aria-label="关闭公告" onClick={()=>{close(true);try{sessionStorage.setItem("notice",site.announcement)}catch{}}}><X size={16}/></button></aside>
}
function Steps(){
  return <section><h2><CheckCircle2/>购买流程</h2>
    <div className="flow">{[
      [<Headphones key="1"/>,"挑选作品","验证邮箱，选择合集或套餐"],
      [<QrCode key="2"/>,"扫码付款","使用支付宝或微信完成付款"],
      [<ReceiptText key="3"/>,"提交单号","填写交易单号，等待人工核款"],
      [<PackageOpen key="4"/>,"查看群入口","发货后，在我的订单中查看"]
    ].map(([icon,title,desc],i)=><div key={i}>{icon}<h3>0{i+1}　{title}</h3><p>{desc}</p></div>)}</div>
  </section>
}
export default function Storefront({catalog,page,slug}:Props){
  const {site}=catalog
  const [me,setMe]=useState<{role:string;verified:boolean}|null>(null)
  useEffect(()=>{if(!catalog.showcase)api("users/me").then(setMe).catch(()=>setMe(null))},[catalog.showcase])
  const info={"关于我":site.about,"用户协议":site.terms,"隐私政策":site.privacy,"版权声明":site.copyright}
  const [topic,setTopic]=useState<Topic>("关于我")
  const [menu,toggle]=useState(false)
  const modal=useRef<HTMLDialogElement>(null)
  function open(t:Topic){setTopic(t);toggle(false);modal.current?.showModal()}
  const featured=catalog.items.filter(p=>p.featured).slice(0,4)
  const work=catalog.items.find(p=>p.slug===slug)
  return <>
    <header><div className="wrap row">
      <Brand site={site}/>
      <nav className={menu?"expanded":""}>
        <a aria-current={page==="home"?"page":undefined} href="/">首页</a>
        <a aria-current={page!=="home"?"page":undefined} href="/products">全部作品</a>
        <button onClick={()=>open("关于我")}>关于我</button>
      </nav>
      <div className="actions">
        {!catalog.showcase&&<><a aria-label="我的订单" href={"/account/orders"}><ReceiptText size={17}/><span>我的订单</span></a>
        <a className="login" href={me?"/account":"/login"}><UserRound size={16}/>{me?"个人中心":"登录"}</a></>}
        <button className="menu" aria-label="导航菜单" aria-expanded={menu} onClick={()=>toggle(!menu)}>{menu?<X/>:<Menu/>}</button>
      </div>
    </div></header>
    <main className="wrap">
      {page==="home"&&<>
        <div className="hero" style={{"--banner":"url("+site.banner+")"} as React.CSSProperties}>
          <img className="portrait" src={site.avatar} alt={site.name}/>
          <h1>{site.name}</h1>
          <p>{site.bio}</p>
          <a className="cta" href="/products">浏览全部作品<ArrowRight size={17}/></a>
        </div>
        <Announcement site={site}/>
        {!!featured.length&&<section><div className="row heading"><h2><Sparkles/>精选作品</h2><a className="more" href="/products">查看全部<ChevronRight/></a></div><Cards works={featured}/></section>}
      </>}
      {page==="detail"&&work?<Detail p={work} site={site} showcase={catalog.showcase}/>:<><Browse catalog={catalog}/><Steps/></>}
    {site.contact&&<section className="notes"><h3>联系我</h3><p>{site.contact}</p></section>}
    </main>
    <footer><div className="wrap row"><div>© {site.brand}　{catalog.demo?"预览版 · 商品与价格均为示例":site.footer}</div>
      <div>{(["关于我","用户协议","隐私政策","版权声明"] as Topic[]).map(t=><button key={t} onClick={()=>open(t)}>{t}</button>)}</div>
    </div></footer>
    <dialog ref={modal} aria-labelledby="modal-title" onClick={e=>{if(e.target===modal.current) modal.current.close()}}>
      <div><button className="close" onClick={()=>modal.current?.close()} aria-label="关闭"><X/></button>
      <h2 id="modal-title">{topic}</h2><p>{info[topic]}</p></div>
    </dialog>
  </>
}
