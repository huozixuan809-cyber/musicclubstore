"use client"
import {useRef,useState} from "react"
import {ArrowLeft,ArrowUpRight,Copy,FolderOpen,PackageOpen,ChevronRight} from "lucide-react"
import {api,useRequest} from "./client"
import {ImageField} from "./image-field"
import {price} from "../lib/catalog"

const date=value=>new Date(value).toLocaleString("zh-CN",{timeZone:"Asia/Shanghai",hour12:false})
function CopyButton({value,label}){
  const [status,set]=useState("")
  return <button type="button" className="link" onClick={async()=>{
    try{await navigator.clipboard.writeText(value);set("已复制")}
    catch{set("请长按复制")}
  }}><Copy size={15}/>{status||label}</button>
}

function Entry({item}){
  const modal=useRef(null)
  const qr=item.qr||item.privateQrKey
  return <div className="entry">
    <div className="entry-body">
      <small>{item.provider} {item.groupName&&" · "+item.groupName}</small>
      <h3>{item.name}</h3>
      {item.groupNo&&<div className="entry-tools"><code>群号 {item.groupNo}</code><CopyButton label="复制群号" value={item.groupNo}/></div>}
      {item.groupUrl&&<div className="entry-tools">
        <a className="link" target="_blank" rel="noopener noreferrer" href={item.groupUrl}>打开群链接<ArrowUpRight size={16}/></a>
        <CopyButton label="复制链接" value={item.groupUrl}/>
      </div>}
      {item.instructions&&<p>{item.instructions}</p>}
    </div>
    {qr&&<><button type="button" className="group-qr" onClick={()=>modal.current.showModal()}>
      <img src={qr} alt={item.name+"群码"}/>放大群码</button>
      <dialog className="group-modal" ref={modal}><div>
        <h2>{item.name}</h2><img src={qr} alt={item.name+"入群二维码"}/>
        <div className="row"><a className="link" download={item.name+".webp"} href={qr}>保存群码</a>
          <button type="button" className="secondary" onClick={()=>modal.current.close()}>关闭</button></div>
      </div></dialog></>}
  </div>
}

function Entries({items}){
  return <div className="entries">{items.map(item=><Entry key={item.id} item={item}/>)}</div>
}

export function Library(){
  const [revision,reload]=useState(0)
  const {data,error}=useRequest("orders/resources",revision)
  return <div className="order-area library">
    <div className="row"><a href="/account" className="link"><ArrowLeft size={16}/>个人中心</a>
      <a href="/account/orders" className="link">我的订单<ChevronRight size={16}/></a></div>
    <div className="row"><h1>我的资源</h1><button className="link" onClick={()=>reload(n=>n+1)}>刷新</button></div>
    {error?<p role="alert">{error.message}</p>:!data?<p>正在读取资源…</p>:!data.orders.length?
      <div className="panel order-empty"><FolderOpen/><p>发货后，可在这里查看各合集的网盘群入口。</p>
        <a className="link" href="/account/orders">查看订单进度</a></div>:
      data.orders.map(row=><div className="panel" key={row.orderNo}>
        <div className="order-cover"><img src={row.cover} alt=""/>
          <div><h2>{row.name}</h2><p>{row.items.length} 个合集 · {date(row.deliveredAt)} 发货</p></div>
          <a className="link" href={"/account/orders/"+row.orderNo}>订单详情<ChevronRight size={16}/></a>
        </div>
        <Entries items={row.items}/>
        {row.version>1&&<p>入口更新于 {date(row.updatedAt)}</p>}
      </div>)}
  </div>
}

function DeliveryForm({row,record,onSaved,cancel}){
  const [items,setItems]=useState(record.items)
  const [reason,setReason]=useState("")
  const [message,say]=useState("")
  const [busy,wait]=useState(false)
  const modal=useRef(null)
  const revise=record.version>0
  const title=revise?"确认更新入口":"确认发货"
  const missing=items.filter(item=>!item.groupNo?.trim()&&!item.groupUrl?.trim()&&!item.privateQrKey)
  function change(id,key,value){
    setItems(prev=>prev.map(item=>item.id===id?{...item,[key]:value}:item))
  }
  async function confirm(){
    if(busy)return
    wait(true)
    try{
      const action=revise?"revise-delivery":"deliver"
      await api("admin/orders/"+row.orderNo+"/"+action,{version:record.version,items,reason})
      modal.current.close()
      onSaved()
    }catch(error){
      say(error.message)
      modal.current.close()
    }finally{wait(false)}
  }
  return <form className="delivery-form" onSubmit={e=>{
    e.preventDefault()
    say("")
    modal.current.showModal()
  }}>
    <p>{revise?"修改仅对本订单生效，保存后买家将看到新入口。":"已按购买时的清单载入当前模板。可为本单调整群入口，每个合集至少填写一项入群方式。"}</p>
    {items.map(item=>{
      function field(key,label,maxLength,type="text"){
        return <label>{label}<input type={type} required={key==="provider"} maxLength={maxLength}
          value={item[key]||""} onChange={e=>change(item.id,key,e.target.value)}/></label>
      }
      return <fieldset key={item.id}><legend>{item.name}</legend>
        <div className="pair">{field("provider","网盘平台",50)}{field("groupName","群名称",80)}</div>
        <div className="pair">{field("groupNo","群号",100)}{field("groupUrl","群链接（HTTPS）",1000,"url")}</div>
        <ImageField kind="delivery" title="上传入群二维码" value={item.privateQrKey} onChange={value=>change(item.id,"privateQrKey",value)}/>
        <label>入群说明<textarea rows={2} maxLength={2000} value={item.instructions||""} onChange={e=>change(item.id,"instructions",e.target.value)}/></label>
      </fieldset>
    })}
    {revise&&<label>更新原因（后台留档）<textarea required maxLength={500} value={reason} onChange={e=>setReason(e.target.value)}/></label>}
    {!!missing.length&&<p className="order-alert">缺少入群方式 · {missing.map(item=>item.name).join("、")}</p>}
    {message&&<p role="alert">{message}</p>}
    <div className="review-actions">
      <button type="button" onClick={cancel}>取消</button>
      <button className="cta" disabled={busy||!!missing.length||(revise&&!reason.trim())}>{revise?"预览更新":"预览发货"}</button>
    </div>
    <dialog className="delivery-preview" ref={modal} onCancel={e=>{if(busy)e.preventDefault()}}>
      <div><h2>{title} · {items.length} 个合集</h2>
        <p>{row.name} · {row.userSnapshot.email}</p><code>{row.orderNo}</code>
        <Entries items={items}/>
        <div className="review-actions">
          <button type="button" disabled={busy} onClick={()=>modal.current.close()}>返回修改</button>
          <button type="button" className="cta" disabled={busy} onClick={confirm}>{busy?"保存中…":title}</button>
        </div>
      </div>
    </dialog>
  </form>
}

export function Delivery({row,admin,onSaved}){
  const path=(admin?"admin/":"")+"orders/"+row.orderNo+"/delivery"
  const {data,error}=useRequest(path)
  const [editing,edit]=useState(false)
  if(error)return <p role="alert">{error.message}</p>
  if(!data)return <p>正在读取交付内容…</p>
  const delivered=data.version>0
  return <div className="delivery-block">
    <div className="row"><h2><PackageOpen size={21}/>{delivered?"网盘群入口":"人工发货"}</h2>
      {admin&&!editing&&<button className={delivered?"link":"cta"} onClick={()=>edit(true)}>{delivered?"维护入口":"准备发货"}</button>}</div>
    {!admin&&<a className="link" href="/account/resources">查看我的资源<ChevronRight size={16}/></a>}
    {admin&&editing?<DeliveryForm row={row} record={data} onSaved={onSaved} cancel={()=>edit(false)}/>:
      delivered?<Entries items={data.items}/>:<p>共 {data.items.length} 个合集，确认发货后买家即可查看。</p>}
    {admin&&data.history&&<details><summary>交付记录 · 版本 {data.version}</summary>
      {data.history.map(h=><div className="history-row" key={h.version}>
        <h3>{h.version===1?"确认发货":"更新入口"} · {date(h.createdAt)}</h3>
        <p>{data.items.filter(item=>h.changed.includes(item.id)).map(item=>item.name).join("、")}</p>
        <p>{h.reason}</p><small>操作人 · {h.actorId}</small>
      </div>)}</details>}
  </div>
}

export function Revenue({select}){
  const {data,error}=useRequest("admin/orders/revenue")
  if(error)return <p role="alert">{error.message}</p>
  if(!data)return <p>正在汇总…</p>
  const total=data.items.reduce((sum,item)=>sum+item.paidFen,0)
  const tests=data.items.reduce((sum,item)=>sum+item.testFen,0)
  return <div className="revenue">
    <div className="row"><h3>累计确认到账</h3><strong>{price(total)}</strong></div>
    <p>仅统计已确认到账的订单，套餐按整单计入。{tests>0&&"其中测试金额 "+price(tests)+"。"}</p>
    {data.items.map(item=><button className="income-row" key={item.id} onClick={()=>select(item.id)}>
      <img src={item.cover} alt=""/>
      <div><h3>{item.name}</h3><p>{item.count} 笔已核款{item.testFen>0&&" · 含测试 "+price(item.testFen)}</p>
        <div className="meter"><div style={{width:(total?100*item.paidFen/total:0)+"%"}}/></div>
      </div>
      <strong>{price(item.paidFen)}</strong><ChevronRight size={15}/>
    </button>)}
  </div>
}
