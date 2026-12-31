import Storefront from "@/components/storefront"
import {getCatalog} from "@/lib/store"
export const dynamic = "force-dynamic"
export default async function Home() {
  return <Storefront catalog={await getCatalog()} page="home" />
}
