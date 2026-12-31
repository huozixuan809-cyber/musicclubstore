import {useState,useEffect} from "react"
export async function api(path,data,method=data?'POST':'GET',headers={}){
  const response=await fetch('/api/v1/'+path,{method,cache:'no-store',headers:{...headers,'Content-Type':'application/json'},body:data?JSON.stringify(data):undefined})
  const payload=await response.json()
  if(!response.ok)throw Object.assign(Error(payload.message),{status:response.status})
  return payload
}

export function useRequest(path,revision=0){
  const [result,set]=useState({})
  useEffect(()=>{
    let active=true
    api(path).then(data=>{if(active)set({path,revision,data})})
      .catch(error=>{if(active)set({path,revision,error})})
    return ()=>{active=false}
  },[path,revision])
  return result.path===path&&result.revision===revision?result:{}
}
