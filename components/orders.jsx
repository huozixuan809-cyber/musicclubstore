"use client"
import {useEffect,useRef,useState} from "react"
import {ArrowLeft,CheckCircle2,Copy,ChevronRight,ReceiptText,RefreshCw,Search} from "lucide-react"
import {api,useRequest} from "./client"
import {Delivery,Revenue} from "./delivery"
import {price} from "../lib/catalog"

const channels={ALIPAY:"支付宝",WECHAT:"微信支付"}
const statuses={PENDING_REVIEW:"待审核",REJECTED:"审核未通过",PAID:"已确认到账，待发货",DELIVERED:"已发货"}
const formatTime=value=>value?new Date(value).toLocaleString("zh-CN",{timeZone:"Asia/Shanghai",hour12:false}):"—"
const statusOf=row=>row.deliveryStatus==="DELIVERED"?"DELIVERED":row.paymentStatus
function Status({row}){
  const status=statusOf(row)
  return <span className={"order-status "+status}>{statuses[status]}</span>
}
function NumberLine({value}){
  const [message,set]=useState("复制")
  return <div className="number-line"><code>{value}</code>
    <button type="button" className="link" onClick={async()=>{
      try{await navigator.clipboard.writeText(value);set("已复制")}
      catch{set("请长按单号复制")}
    }}><Copy size={14}/>{message}</button>
  </div>
}
function Product({item}){
  return <div className="order-product">
    <div className="order-cover"><img src={item.cover} alt=""/><div>
      <small>{item.type==="BUNDLE"?"组合套餐":"单合集"} · {item.contents.length} 个合集</small>
      <h2>{item.name}</h2></div></div>
    <div className="included">{item.contents.map((c,i)=><p key={i}>{c.name}</p>)}</div>
    <div className="row"><span>应付金额</span><strong>{price(item.priceFen)}</strong></div>
  </div>
}
function PaymentCode({method}){
  const dialog=useRef(null)
  return <div className="payment-code">
    <button type="button" aria-label="放大收款码" onClick={()=>dialog.current.showModal()}>
      <img src={method.qr} alt={channels[method.channel]+"收款码"}/>
    </button>
    <div><p>{method.note}</p><p>点击图片放大，或长按保存</p>
      <a className="link" href={method.qr} download={method.channel+".webp"}>保存收款码</a>
    </div>
    <dialog ref={dialog}><div><img src={method.qr} alt="收款码"/>
      <button type="button" className="link" onClick={()=>dialog.current.close()}>关闭</button></div></dialog>
  </div>
}
function restoreDraft(key){
  try{
    const saved=JSON.parse(sessionStorage.getItem(key))
    if(saved)return saved
  }catch{}
  return {key:crypto.randomUUID(),transactionId:"",buyerRemark:"",channel:""}
}
export function Purchase({slug,me,site}){
  const {data,error}=useRequest("purchase/"+slug)
  const storageKey="purchase:"+me.id+":"+slug
  const [draft,setDraft]=useState(()=>restoreDraft(storageKey))
  const [receipt,finish]=useState(null)
  const [busy,wait]=useState(false)
  const [message,say]=useState("")
  const contact=site.contact&&<p>联系站主核对 · {site.contact}</p>
  function update(values){
    const next={...draft,productVersion:draft.productVersion??data.item.version,...values}
    setDraft(next)
    try{sessionStorage.setItem(storageKey,JSON.stringify(next))}catch{}
  }
  async function submit(event){
    event.preventDefault()
    if(busy)return
    wait(true)
    say("")
    try{
      const {channel,transactionId,buyerRemark,productVersion}=draft
      const result=await api("orders",{productId:slug,productVersion,channel,transactionId,buyerRemark,
        simulation:data.simulation},"POST",{"Idempotency-Key":draft.key})
      finish(result)
      try{sessionStorage.removeItem(storageKey)}catch{}
      window.scrollTo(0,0)
    }catch(e){
      say(e.status?e.message:"暂时无法确认提交结果。请先查看我的订单，或在此重试，请勿重复付款。")
    }finally{wait(false)}
  }
  if(receipt)return <div className="panel receipt">
    <CheckCircle2 size={38}/><h1>订单已登记</h1><p>等待站主人工核款，请勿重复付款。售后请提供站内订单号。</p>
    <NumberLine value={receipt.orderNo}/><a className="cta" href={"/account/orders/"+receipt.orderNo}>查看订单<ChevronRight size={16}/></a>
  </div>
  const savedFields=draft.transactionId&&<div className="order-alert">
    <p>已保留登记草稿 · {channels[draft.channel]}</p>
    <code>{draft.transactionId}</code><p>{draft.buyerRemark}</p>
    <a className="link" href="/account/orders">查看已登记的订单</a>
  </div>
  if(error)return <div className="panel"><h2>{error.message}</h2>{contact}{savedFields}
    <a className="link" href="/account">前往个人中心</a></div>
  if(!data)return <p>正在读取商品…</p>
  const {item,methods,simulation,email,phone}=data
  const method=methods.find(m=>m.channel===draft.channel)
  const stale=draft.productVersion && draft.productVersion!==item.version
  return <div className="order-area">
    <a className="link" href={"/products/"+slug}><ArrowLeft size={16}/>返回作品</a>
    <div className="row"><h1>购买登记</h1><a className="link" href="/account/orders">我的订单</a></div>
    <div className="purchase-layout">
      <div className="panel"><Product item={item}/><hr/>
        <h3>{me.nickname}</h3><p>{email} {phone}</p>{contact}
      </div>
      <div className="panel">
        {!methods.length?<><h2>付款方式暂未开放</h2><p>如已付款，请保留账单并联系站主，切勿重复付款。</p>{savedFields}</>:
        <form onSubmit={submit}>
          <h2>{simulation?"本地测试登记":"选择付款方式"}</h2>
          {simulation?<p className="order-alert">仅供本机演示，请勿转账。选择渠道后填写虚构交易单号。</p>:
            <p>请先完成付款，再填写支付账单中的交易单号。提交后需人工核款和发货，可在我的订单查看进度。</p>}
          <div className="pay-choices">{methods.map(m=><button key={m.channel} type="button"
            aria-pressed={draft.channel===m.channel} onClick={()=>update({channel:m.channel})}>
            {channels[m.channel]}{simulation?" · 测试":""}</button>)}</div>
          {method?.qr&&!stale&&<PaymentCode method={method}/>}
          {!method&&draft.channel&&<p role="alert">原渠道已关闭，已付款请勿重复付款，请联系站主核对。</p>}
          {stale&&<p role="alert">商品已变更，已付款请勿重复付款，请联系站主核对。</p>}
          <label>交易单号<input required maxLength={128} autoComplete="off" placeholder={simulation?"例如 000123456789":"填写支付账单中的交易单号"}
            value={draft.transactionId} onChange={e=>update({transactionId:e.target.value})}/></label>
          <label>付款备注（选填）<textarea rows={2} maxLength={500} value={draft.buyerRemark} onChange={e=>update({buyerRemark:e.target.value})}/></label>
          {message&&<div role="alert" className="order-alert">{message}{contact}</div>}
          <button className="cta" disabled={!!stale||!method||!draft.transactionId.trim()||busy}>{busy?"提交中…":"我已购买，提交订单"}</button>
          {stale&&<button type="button" className="link" onClick={()=>{
            if(confirm("已付款请先联系站主核对。确认清空当前草稿并按新条件登记？")){
              sessionStorage.removeItem(storageKey)
              setDraft(restoreDraft(storageKey))
            }
          }}>清空草稿，重新登记</button>}
        </form>}
      </div>
    </div>
  </div>
}

function Review({row,onReviewed}){
  const dialog=useRef(null)
  const [action,setAction]=useState("")
  const [busy,wait]=useState(false)
  const [message,say]=useState("")
  const approve=action==="approve"
  const title=approve?"确认到账":"审核未通过"
  function open(action){
    setAction(action)
    say("")
    dialog.current.showModal()
  }
  async function save(e){
    e.preventDefault()
    if(busy)return
    const body=Object.fromEntries(new FormData(e.currentTarget))
    if(!approve&&!body.rejectionReason.trim())return say("请填写用户可见的原因")
    wait(true)
    try{
      await api("admin/orders/"+row.orderNo+"/"+action,body)
      dialog.current.close()
      onReviewed()
    }catch(error){say(error.message)}finally{wait(false)}
  }
  return <div className="review-box">
    <h3>人工核款</h3><p>请逐项核对收款账户、交易单号、金额、时间与到账状态。</p>
    <div className="review-actions">
      <button className="secondary" onClick={()=>open("reject")}>审核未通过</button>
      <button className="cta" disabled={row.alreadyPaid} onClick={()=>open("approve")}>确认到账</button>
    </div>
    <dialog ref={dialog} onCancel={e=>{if(busy)e.preventDefault()}} aria-label={title}>
      <div><form onSubmit={save} key={action}>
        <h2>{title}</h2><div><p>站内订单号</p><code>{row.orderNo}</code>
          <p>{channels[row.channel]}交易单号</p><code>{row.transactionIdRaw}</code></div>
        <div className="row">应付金额<strong>{price(row.amountFen)}</strong></div>
        {approve?<p>{row.simulation?"本地测试订单。":""}确认后进入待发货，买家需等待单独发货。</p>:
          <label>未通过原因（买家可见）<textarea name="rejectionReason" rows={3} required maxLength={500}/></label>}
        <label>内部备注（仅后台可见）<textarea name="internalNotes" rows={2} maxLength={1000}/></label>
        {message&&<p role="alert">{message}</p>}
        <div className="review-actions"><button type="button" disabled={busy} onClick={()=>dialog.current.close()}>取消</button>
          <button className="cta" disabled={busy}>{busy?"处理中…":approve?"已核对，确认到账":"确认未通过"}</button></div>
      </form></div>
    </dialog>
  </div>
}

function OrderDetail({row,admin,support,site,onReviewed}){
  const pending=row.paymentStatus==="PENDING_REVIEW"
  const rejected=row.paymentStatus==="REJECTED"
  const buyer=row.userSnapshot
  return <>
    <div className="row order-title"><h2>订单详情</h2><Status row={row}/></div>
    <NumberLine value={row.orderNo}/>
    {row.simulation&&<small>本地测试订单 · 无真实资金往来</small>}
    {row.duplicate&&<p className="order-alert">{row.alreadyPaid?"该交易已在其他订单核销，禁止重复确认。":"同渠道交易单号有重复登记，请核对相关订单。"}</p>}
    {!admin&&pending&&<p>已登记，等待站主核款，请勿重复付款。</p>}
    {rejected&&<div className="order-alert">未通过原因 · {row.rejectionReason}
      {!admin&&<><p>请使用正确的交易单号重新登记，无需再次付款。{site.contact}</p>
        <a className="link" href={"/purchase/"+row.productSnapshot.slug}>重新登记 →</a></>}</div>}
    <Product item={row.productSnapshot}/>
    {row.paymentStatus==="PAID"&&!support&&(admin||row.deliveryStatus==="DELIVERED")&&
      <Delivery row={row} admin={admin} onSaved={onReviewed}/>}
    <dl className="order-facts">
      <dt>支付渠道</dt><dd>{channels[row.channel]}</dd>
      <dt>交易单号</dt><dd><code>{row.transactionIdRaw}</code></dd>
      {buyer&&<><dt>登记联系方式</dt><dd>{buyer.nickname} {buyer.email} {buyer.phone}</dd></>}
      {row.userId&&<><dt>用户 ID</dt><dd>{row.userId}</dd></>}
      {!support&&<><dt>付款备注</dt><dd>{row.buyerRemark||"—"}</dd></>}
      {admin&&!support&&<><dt>内部备注</dt><dd>{row.internalNotes||"—"}</dd></>}
    </dl>
    <h3>订单进度</h3>
    <dl className="order-facts timeline">
      <dt>登记时间</dt><dd>{formatTime(row.submittedAt)}</dd>
      <dt>{rejected?"审核未通过":"确认到账"}</dt><dd>{formatTime(row.reviewedAt)}
        {row.reviewedBy&&<p>审核人 · {row.reviewedBy}</p>}</dd>
      <dt>发货时间</dt><dd>{formatTime(row.deliveredAt)}</dd>
    </dl>
    {admin&&!support&&pending&&<Review row={row} onReviewed={onReviewed}/>}
    {!admin&&<p>请保留支付平台账单。售后核对时，请提供站内订单号。</p>}
  </>
}

function AdminFilters({products,filters,apply}){
  function select(key,title,options){
    return <select aria-label={title} name={key} defaultValue={filters[key]||""}>
      <option value="">{title}</option>{Object.entries(options).map(([value,label])=>
        <option key={value} value={value}>{label}</option>)}
    </select>
  }
  return <form className="order-search" onSubmit={e=>{
    e.preventDefault()
    apply(Object.fromEntries(new FormData(e.currentTarget)))
  }}>
    <div className="row"><input name="q" type="search" defaultValue={filters.q} aria-label="搜索订单" placeholder="站内单号、交易单号、用户 ID、邮箱或手机号"/>
      <button className="cta"><Search size={16}/>查询</button></div>
    <div className="filter-grid">
      {select("productId","全部商品",Object.fromEntries(products.map(p=>[p.slug,p.name])))}
      {select("channel","全部渠道",channels)}
      {select("paymentStatus","全部付款状态",{PENDING_REVIEW:"待审核",PAID:"已确认到账",REJECTED:"审核未通过"})}
      {select("deliveryStatus","全部发货状态",{PENDING:"未发货",DELIVERED:"已发货"})}
      <label>登记起始日<input type="date" name="from" defaultValue={filters.from}/></label>
      <label>登记截止日<input type="date" name="to" defaultValue={filters.to}/></label>
      <button type="button" className="link" onClick={()=>apply({})}>清空筛选</button>
    </div>
  </form>
}

export function Orders({admin=false,support=false,products=[],initialFilters={},initialOrder="",site,refresh}){
  const [income,showIncome]=useState(false)
  const [order,open]=useState(initialOrder)
  const [filters,apply]=useState(initialFilters)
  const [revision,reload]=useState(0)
  const path=(admin?"admin/":"")+"orders"+(order?"/"+order:"?"+new URLSearchParams(filters))
  const {data,error}=useRequest(path,revision)
  const update=()=>reload(n=>n+1)
  useEffect(()=>{
    if(admin)return
    window.addEventListener("focus",update)
    return ()=>window.removeEventListener("focus",update)
  },[admin])
  const back=order?"/account/orders":"/account"
  const label=order?"返回订单列表":"个人中心"
  function view(number){
    open(number)
    window.scrollTo(0,0)
  }
  return <div className={admin?"order-area":"panel order-area"}>
    <div className="row">
      {admin?order?<button className="link" onClick={()=>view("")}><ArrowLeft size={16}/>{label}</button>:<h2>订单管理</h2>:
        <a className="link" href={back}><ArrowLeft size={16}/>{label}</a>}
      <div className="entry-tools">
        {admin&&!support&&!order&&<button className={income?"secondary":"link"} onClick={()=>showIncome(!income)}>{income?"返回订单":"商品收入汇总"}</button>}
        <button className="link" onClick={update}><RefreshCw size={15}/>刷新</button>
      </div>
    </div>
    {income?<Revenue key={revision} select={productId=>{apply({productId,paymentStatus:"PAID"});showIncome(false)}}/>:<>
    {!order&&(admin?<AdminFilters key={JSON.stringify(filters)} products={products} filters={filters} apply={apply}/>:
      <><h1>我的订单</h1><div className="tabs">
        {Object.entries({"":"全部",...statuses}).map(([key,name])=>
          <button key={key} aria-pressed={(filters.deliveryStatus==="DELIVERED"?"DELIVERED":filters.paymentStatus||"")===key}
            onClick={()=>apply(key==="DELIVERED"?{deliveryStatus:key}:key==="PAID"?{paymentStatus:key,deliveryStatus:"PENDING"}:{paymentStatus:key})}>
            {key==="PAID"?"待发货":name}</button>)}
      </div></>)}
    {error?<p role="alert">{error.message}</p>:!data?<p>正在读取订单…</p>:order?
      <OrderDetail row={data} admin={admin} support={support} site={site} onReviewed={()=>{update();refresh()}}/>:
      <div>
        {!data.total?<div className="order-empty"><ReceiptText/><p>暂无符合条件的订单</p>{!admin&&<a className="link" href="/products">浏览全部作品</a>}</div>:
          <p>共 {data.total} 笔订单</p>}
        {data.items.map(row=>{
          const Row=admin?"button":"a"
          const attrs=admin?{onClick:()=>view(row.orderNo)}:{href:"/account/orders/"+row.orderNo}
          return <Row className="order-row" key={row.orderNo} {...attrs}>
            <img src={row.cover} alt=""/>
            <div><h3>{row.name}</h3><code>{row.orderNo}</code>
              <p>{formatTime(row.submittedAt)} · {channels[row.channel]}{row.simulation?" · 测试":""}</p>
              {row.duplicate&&<small className="duplicate">交易单号重复</small>}</div>
            <div className="order-amount"><strong>{price(row.amountFen)}</strong><Status row={row}/></div>
            <ChevronRight size={17}/>
          </Row>
        })}
        {data.pages>1&&<div className="row pager">
          <button disabled={data.page===1} onClick={()=>apply({...filters,page:data.page-1})}>上一页</button>
          {data.page} / {data.pages}
          <button disabled={data.page>=data.pages} onClick={()=>apply({...filters,page:data.page+1})}>下一页</button>
        </div>}
      </div>}
    </>}
  </div>
}
