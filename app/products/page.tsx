import Storefront from "@/components/storefront"
import {getCatalog} from "@/lib/store"
export const dynamic = "force-dynamic"
export default async function Products() {
  return <Storefront catalog={await getCatalog()} page="list" />
}
