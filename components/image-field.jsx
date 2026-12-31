"use client"
import {useState} from "react"
import {ImagePlus} from "lucide-react"
export function ImageField({title,kind,value,onChange}){
  const [message,set]=useState("")
  const [busy,setBusy]=useState(false)
  async function upload(e){
    const f=e.target.files?.[0]
    if(!f)return
    e.target.value=""
    setBusy(true)
    set("")
    try{
      const result=await fetch("/api/v1/media",{method:"POST",headers:{"x-image-kind":kind},body:f})
      const data=await result.json()
      if(!result.ok)throw Error(data.message)
      onChange(kind==="avatar"?data.id:data.url)
      set("已上传，保存后生效")
    }catch(err){set(err.message)}finally{setBusy(false)}
  }
  return <div className="upload">
    {value&&<img alt={title} src={kind==="avatar"?"/api/v1/media/"+value:value}/>}
    <label><ImagePlus size={17}/>{busy?"正在上传…":title}<input type="file" disabled={busy} onChange={upload} accept="image/png,image/jpeg,image/webp"/></label>
    {value&&kind!=="avatar"&&<button type="button" onClick={()=>{set("");onChange("")}}>移除</button>}
    {busy&&<input className="upload-block" aria-label="请等待图片上传" required value="" onChange={()=>{}}/>}<small role="status">{message}</small>
  </div>
}
