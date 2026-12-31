import Storefront from "@/components/storefront"
import {getCatalog} from "@/lib/store"
import {notFound} from "next/navigation"
export const dynamic = "force-dynamic"
export default async function Product({params}:{params:Promise<{slug:string}>}) {
  const {slug} = await params
  const catalog = await getCatalog()
  if (!catalog.items.some(p=>p.slug===slug)) notFound()
  return <Storefront catalog={catalog} page="detail" slug={slug} />
}
