import {isShowcase} from "@/lib/showcase"
import {cookies} from "next/headers"
import {notFound,redirect} from "next/navigation"
import Workspace from "@/components/workspace"
import {storage} from "@/server/db.mjs"
import {current} from "@/server/auth.mjs"
import {staff} from "@/server/shop.mjs"
import {getCatalog} from "@/lib/store"
export const dynamic="force-dynamic"
export default async function Screen({params}:{params:Promise<{screen:string[]}>}){
  if(isShowcase())notFound()
  const {screen:parts}=await params
  const path=parts.join("/")
  const purchase=/^purchase\/[a-z0-9_-]{1,80}$/.test(path)
  const orders=/^account\/orders(?:\/ASMR[0-9A-F]{20})?$/.test(path)
  const screen=purchase?"purchase":orders?"orders":path
  if(!purchase&&!orders&&!["account/resources","login","register","verify-email","forgot-password","reset-password","admin","account"].includes(screen))notFound()
  if(purchase||orders||screen==="account/resources"||screen==="admin"||screen==="account"){
    const headers=new Headers({cookie:(await cookies()).toString()})
    const {u}=await current(await storage(),{headers})
    if(!u)redirect("/login?next="+encodeURIComponent("/"+path))
    if(screen==="admin"&&!staff(u))notFound()
  }
  const {site,demo}=await getCatalog()
  return <Workspace screen={screen} identifier={purchase?parts[1]:parts[2]} site={site} demo={demo}/>
}
