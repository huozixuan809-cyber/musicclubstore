"use client"
import {useState,useEffect} from "react"
import {ArrowUp,ArrowDown,GripVertical,Pin,Plus,ChevronRight,Layers,Users,Package,Settings,LayoutDashboard,Tags,ClipboardList} from "lucide-react"
import {Orders} from "./orders"
import {api} from "./client"
import {ImageField} from "./image-field"
import {price} from "../lib/catalog"

const sections={home:["概览",LayoutDashboard],orders:["订单管理",ClipboardList],products:["商品管理",Package],resources:["合集与交付",Layers],categories:["分类管理",Tags],users:["用户与权限",Users],settings:["网站设置",Settings],logs:["操作记录",ClipboardList]}
const titles={products:"商品",resources:"合集",categories:"分类"}
const start={
  products:{name:"",summary:"",description:"",price:"",type:"SINGLE",resourceIds:[],tags:[],status:"DRAFT",featured:false,pinned:false,sortOrder:0},
  resources:{provider:"百度网盘",status:"ACTIVE"},
  categories:{status:"ACTIVE",sortOrder:0}
}
const states={ACTIVE:"使用中",ARCHIVED:"已归档",PUBLISHED:"已上架",DRAFT:"已下架"}
const roles={USER:"用户",SUPPORT:"客服",ADMIN:"管理员",OWNER:"站主"}
export function Editor({tab,item,data,save,busy,cancel}){
  const [v,set]=useState(()=>({...item,price:item.priceFen==null?"":(item.priceFen/100).toFixed(2),tagText:item.tags?.join("，")||""}))
  function change(key,value){set(old=>({...old,[key]:value}))}
  function field(key,label,kind="text",required=false){
    const props={value:v[key]??"",required,onChange:e=>change(key,e.target.value)}
    return <label>{label}{kind==="area"?<textarea rows={3} {...props}/>:<input type={kind} {...props}/>}</label>
  }
  function select(key,title,options){
    return <label>{title}<select required value={v[key]||""} onChange={e=>change(key,e.target.value)}>
      <option value="">请选择</option>{options.map(([key,value])=><option key={key} value={key}>{value}</option>)}
    </select></label>
  }
  function image(key,label,kind="public"){
    return <ImageField kind={kind} title={label} value={v[key]} onChange={value=>change(key,value)}/>
  }
  function submit(e){
    e.preventDefault()
    const body={...v,sortOrder:Number(v.sortOrder||0)}
    if(tab==="products"){
      body.tags=v.tagText.split(/[,，]/)
      body.priceFen=Math.round(Number(v.price)*100)
    }
    save(tab,body)
  }
  const statuses=Object.entries(states).filter(([key])=>key==="ARCHIVED"||(tab==="products"?key!=="ACTIVE":key==="ACTIVE"))
  return <form className="editor" onSubmit={submit}>
    <div className="row"><h2>{tab==="settings"?"网站设置":(v.rev?"编辑":"新增")+titles[tab]}</h2>
      {tab!=="settings"&&<button type="button" onClick={cancel}>取消</button>}</div>
    {tab==="categories"&&<div className="pair">{field("name","分类名称","text",true)}{field("sortOrder","排序值（小的在前）","number")}</div>}
    {tab==="products"&&<>
      {image("cover","上传商品封面")}
      <div className="cover-options">{[["train","雪夜列车"],["forest","林间流萤"],["library","星夜书房"]].map(([id,name])=>
        <button key={id} type="button" aria-pressed={v.cover==="/art/"+id+".webp"} onClick={()=>change("cover","/art/"+id+".webp")}>
          <img src={"/art/"+id+".webp"} alt={name}/></button>)}</div>
      <div className="pair">{field("name","商品名称","text",true)}
        <label>售价（元）<input type="number" min="0.01" step="0.01" max="999999.99" required value={v.price} onChange={e=>change("price",e.target.value)}/></label>
        {select("categoryId","分类",data.categories.map(c=>[c.id,c.name]))}
        {select("type","商品类型",[["SINGLE","单合集"],["BUNDLE","组合套餐"]])}
      </div>
      <fieldset><legend>包含的合集</legend>
        {!data.resources.length&&<p>请先在「合集与交付」添加合集。</p>}
        {data.resources.map(r=><label className="check" key={r.id}>
          <input type="checkbox" checked={v.resourceIds.includes(r.id)} onChange={e=>change("resourceIds",e.target.checked?v.type==="SINGLE"?[r.id]:[...v.resourceIds,r.id]:v.resourceIds.filter(id=>id!==r.id))}/>
          {r.publicName}{r.status==="ARCHIVED"?"（已归档）":""}</label>)}
      </fieldset>
      {field("summary","一句话简介","text",true)}{field("description","商品详情","area",true)}
      {field("tagText","标签（逗号分隔）")}
      <div className="actions">{[["pinned","列表置顶"],["featured","首页精选"]].map(([key,title])=><label className="check" key={key}><input type="checkbox" checked={!!v[key]} onChange={e=>change(key,e.target.checked)}/>{title}</label>)}</div>
    </>}
    {tab==="resources"&&<>
      {field("publicName","公开名称","text",true)}{field("publicSummary","公开简介","area",true)}
      <h3>私有交付模板</h3><p>以下字段不会在公开作品页显示。修改模板供后续发货使用。</p>
      <div className="pair">{field("provider","网盘平台","text",true)}{field("groupName","群名称")}{field("groupNo","群号")}{field("groupUrl","群邀请链接","url")}</div>
      {image("privateQrKey","上传入群二维码","delivery")}
      {field("instructions","入群说明","area")}
    </>}
    {tab==="settings"?<>
      <div className="pair">{field("name","站名","text",true)}{field("brand","英文名","text",true)}
      {image("avatar","工作室头像")}{image("banner","主页头图")}</div>
      {field("bio","首页简介")}{field("about","关于我","area")}{field("announcement","公告")}{field("contact","联系方式（留空隐藏）")}
      <h3>收款渠道</h3><p>启用后，已验证邮箱的买家可在购买登记页查看收款码。</p>
      {["alipay","wechat"].map(k=>{
        const pay=v[k]||{}
        const patch=(value)=>set(prev=>({...prev,[k]:{...prev[k],...value}}))
        return <fieldset key={k}><legend>{k==="alipay"?"支付宝":"微信支付"}</legend>
          <label className="check"><input type="checkbox" checked={!!pay.enabled} onChange={e=>patch({enabled:e.target.checked})}/>启用渠道</label>
          <ImageField kind="payment" title="上传收款码" value={pay.qr} onChange={qr=>patch({qr})}/>
          <label>付款说明<input value={pay.note||""} onChange={e=>patch({note:e.target.value})}/></label>
        </fieldset>
      })}
      {field("notices","购买须知","area")}{field("copyright","版权声明","area")}{field("terms","用户协议","area")}{field("privacy","隐私政策","area")}{field("footer","页脚")}
    </>:select("status","状态",statuses)}
    <div className="save"><button className="cta" disabled={busy}>{busy?"正在保存…":"保存修改"}</button></div>
  </form>
}
export function List({data,tab,edit,save,busy}){
  const [drag,setDrag]=useState(null)
  const rows=data[tab],products=tab==="products"
  function move(i,to){
    if(busy||i===null||i===to||!rows[to]||!!rows[i].pinned!==!!rows[to].pinned)return
    const items=rows.map(({slug,rev})=>({slug,rev}))
    items.splice(to,0,...items.splice(i,1))
    save("reorder",{items})
  }
  return <>
    <div className="row"><h2>{sections[tab][0]}</h2><button className="cta" onClick={()=>edit({...start[tab],sortOrder:rows.length})}><Plus size={16}/>新增{titles[tab]}</button></div>
    {products&&<p>同一置顶分组内可拖动或用箭头排序。首页展示前四件精选作品。</p>}
    {tab!=="products"&&<p>归档后，关联商品将从前台隐藏。</p>}
    {!rows.length&&<p>还没有{titles[tab]}</p>}
    {rows.map((p,i)=><div key={p._id} className="record" draggable={products} onDragStart={()=>setDrag(i)} onDragOver={e=>e.preventDefault()} onDragEnd={()=>setDrag(null)} onDrop={()=>move(drag,i)}>
      {products&&<><GripVertical className="grip" size={18}/><img src={p.cover} alt=""/></>}
      <div className="grow"><h3>{p.name||p.publicName}</h3><p>{products?price(p.priceFen)+" · ":""}{states[p.status]}{p.featured?" · 精选":""}{p.pinned?" · 置顶":""}
      {tab==="resources"&&(!p.groupUrl&&!p.groupNo&&!p.privateQrKey)?" · 待补充交付":""}</p></div>
      {products&&<div className="moves">
        <button disabled={busy} aria-label={p.pinned?"取消置顶":"置顶"} className={p.pinned?"active":""} onClick={()=>save(tab,{...p,pinned:!p.pinned})}><Pin size={17}/></button>
        {[-1,1].map(n=><button key={n} disabled={busy||!rows[i+n]||!!rows[i+n].pinned!==!!p.pinned} aria-label={n===1?"下移":"上移"} onClick={()=>move(i,i+n)}>{n===1?<ArrowDown size={17}/>:<ArrowUp size={17}/>}</button>)}
      </div>}
      <button className="link" onClick={()=>edit(p)}>编辑<ChevronRight size={15}/></button>
    </div>)}
  </>
}
export default function Admin({me}){
  const owner=me.role==="OWNER",support=me.role==="SUPPORT"
  const [data,set]=useState(null),[tab,go]=useState("home"),[item,edit]=useState(null),[msg,say]=useState(""),[busy,wait]=useState(false)
  async function refresh(){set(await api("admin/dashboard"))}
  useEffect(()=>{refresh().catch(e=>say(e.message))},[])
  async function save(path,body){
    if(busy)return
    say("");wait(true)
    try{
      await api("admin/"+path,body)
      await refresh()
      edit(null)
      say("已保存")
    }catch(e){say(e.message)}finally{wait(false)}
  }
  const [query,setQuery]=useState({filters:{},revision:0})
  function navigate(key,filters={}){
    setQuery(previous=>({filters,revision:previous.revision+1}))
    go(key)
    edit(null)
    say("")
    if(key==="home")refresh().catch(e=>say(e.message))
  }
  const today=new Date().toLocaleDateString("sv-SE",{timeZone:"Asia/Shanghai"})
  const tabs=Object.keys(sections).filter(k=>owner||(support?["home","users","orders"].includes(k):!["settings","logs"].includes(k)))
  return <div className="admin">
    <div className="sidebar"><h2>工作室管理</h2><small>{roles[me.role]} · {me.nickname}</small>
      <div>{tabs.map(k=>{const [title,Icon]=sections[k];return <button key={k} className={tab===k?"active":""} onClick={()=>navigate(k)}><Icon size={18}/>{title}</button>})}</div>
    </div>
    <div className="panel">
      {msg&&<p className="notice" role="status">{msg}</p>}
      {data&&<>
        {tab==="home"&&<><h2>工作室概览</h2><div className="stats">{["products","resources","users"].filter(k=>data[k]).map(k=><button key={k} onClick={()=>navigate(k)}>{sections[k][0]}<strong>{data[k].length}</strong></button>)}
          {[
            ["今日登记","today",{from:today,to:today}],
            ["待审核","pending",{paymentStatus:"PENDING_REVIEW"}],
            ["待发货","waiting",{paymentStatus:"PAID",deliveryStatus:"PENDING"}],
            ["已发货","delivered",{deliveryStatus:"DELIVERED"}],
            ["确认到账总额","paidFen",{paymentStatus:"PAID"}]
          ].map(([label,key,filters])=><button key={key} onClick={()=>navigate("orders",filters)}>{label}
            <strong>{key==="paidFen"?price(data.stats[key]):data.stats[key]}</strong></button>)}
          </div>
          {!support&&<><h3>发布作品</h3><p>先建立分类和合集，再创建商品、设置价格并上架。交付模板仅供后台使用。</p><a className="link" href="/products">查看作品橱窗 <ChevronRight size={16}/></a></>}
        </>}
        {tab==="orders"&&<Orders admin support={support} products={data.products} initialFilters={query.filters}
          key={query.revision} refresh={()=>refresh().catch(e=>say(e.message))}/>}
        {(item||tab==="settings")?<Editor key={tab+":"+(item?._id||data.settings?.rev)} tab={tab} item={item||data.settings} data={data} save={save} busy={busy} cancel={()=>edit(null)}/>:titles[tab]&&<List data={data} tab={tab} edit={edit} save={save} busy={busy}/>}
        {tab==="users"&&<><h2>用户与权限</h2>{data.users.map(u=><div className="record" key={u.id}>
          <div className="grow"><h3>{u.nickname||"用户"}</h3><p>{u.email} {u.phone}</p></div>
          <button className="link" onClick={()=>navigate("orders",{q:u.id})}>订单</button>
          {owner&&u.role!=="OWNER"?<select aria-label="设置角色" value={u.role} disabled={busy} onChange={e=>{if(confirm("确认更改该用户的权限并使其退出登录？"))save("users",{...u,role:e.target.value})}}>{["USER","SUPPORT","ADMIN"].map(r=><option key={r} value={r}>{roles[r]}</option>)}</select>:<span>{roles[u.role]}</span>}
          {!support&&u.role!=="OWNER"&&(owner||u.role==="USER")&&<button disabled={busy} onClick={()=>{if(confirm("确认修改该账户状态？"))save("users",{...u,disabled:!u.disabled})}}>{u.disabled?"恢复":"禁用"}</button>}
        </div>)}</>}
        {tab==="logs"&&<><h2>最近操作</h2>{data.logs.map(l=><div className="record" key={l._id}><div><h3>{({"orders/submit":"登记订单","admin/orders/approve":"确认到账","admin/orders/reject":"审核未通过","admin/orders/deliver":"确认发货","admin/orders/revise-delivery":"维护群入口"})[l.action]||sections[l.action.split("/")[1]]?.[0]||({"init-owner":"初始化站主","admin/reorder":"调整排序"})[l.action]}</h3><p>{new Date(l.createdAt).toLocaleString("zh-CN",{timeZone:"Asia/Shanghai"})} · {data.users.find(u=>u.id===l.actorId)?.email} · {l.targetId}</p>{l.reason&&<p>{l.reason}</p>}</div></div>)}</>}
      </>}
    </div>
  </div>
}
