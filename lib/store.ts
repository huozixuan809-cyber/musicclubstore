import {isShowcase} from "@/lib/showcase"
import {storage} from "@/server/db.mjs"
import {published} from "@/server/shop.mjs"
import {publicCatalog,type Catalog} from "./catalog"
import {showcaseProducts,showcaseResources,categories} from "./demo"
import {defaults} from "./site"
export async function getCatalog(): Promise<Catalog & {demo:boolean;showcase?:boolean;site:typeof defaults}> {
  if(isShowcase()){
    const site={...defaults,announcement:"网站预览中，作品与价格均为示例。暂未开放购买，请勿转账。"}
    return {...publicCatalog(showcaseProducts,showcaseResources,categories),site,demo:true,showcase:true}
  }
  return await published(await storage()) as Catalog & {demo:boolean;showcase?:boolean;site:typeof defaults}
}
