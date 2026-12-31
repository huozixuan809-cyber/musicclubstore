import {isShowcase} from "@/lib/showcase"
import {handle} from "@/server/api.mjs"
export const runtime="nodejs"
export const dynamic="force-dynamic"
export function GET(req: Request){return isShowcase()
  ? Response.json({message:"预览期间暂未开放"},{status:404})
  : handle(req,undefined)}
export const POST=GET
export const PATCH=GET
