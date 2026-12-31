import {getCatalog} from "@/lib/store"
export async function GET() {
  return Response.json((await getCatalog()).categories)
}
