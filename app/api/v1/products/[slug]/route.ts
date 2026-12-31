import {getCatalog} from "@/lib/store"
export async function GET(_: Request, {params}:{params:Promise<{slug:string}>}) {
  const {slug} = await params
  const product = (await getCatalog()).items.find(p=>p.slug===slug)
  return product ? Response.json(product) : Response.json({message:"作品不存在或已下架"},{status:404})
}
