export interface Resource {
  id: string
  publicName: string
  publicSummary: string
  status: "ACTIVE" | "ARCHIVED"
}

export interface Product {
  slug: string
  name: string
  type: "SINGLE" | "BUNDLE"
  summary: string
  description: string
  categoryId: string
  tags: string[]
  priceFen: number
  cover: string
  resourceIds: string[]
  pinned?: boolean
  featured: boolean
  sortOrder: number
  version: number
  status: "PUBLISHED" | "DRAFT" | "ARCHIVED"
}

export interface Category { id: string; name: string; sortOrder: number; status: "ACTIVE" | "ARCHIVED" }

export function publicCatalog(products: Product[], resources: Resource[], categories: Category[]) {
  const byId = new Map(resources.filter(r => r.status === "ACTIVE").map(r => [r.id, r]))
  const active = categories.filter(c => c.status === "ACTIVE").sort((a,b) => a.sortOrder - b.sortOrder)
  const items = products.flatMap(p => {
    const category = active.find(c => c.id === p.categoryId)
    if (!category || p.status !== "PUBLISHED" || !Number.isSafeInteger(p.priceFen) || p.priceFen < 0) return []
    const ids = p.resourceIds
    if (new Set(ids).size !== ids.length || (p.type === "SINGLE" ? ids.length !== 1 : p.type !== "BUNDLE" || ids.length < 2)) return []
    if (ids.some(id => !byId.has(id))) return []
    // Project public fields explicitly. A resource document can also hold private delivery data.
    const contents = ids.map(id => {
      const {publicName, publicSummary} = byId.get(id)!
      return {name: publicName, summary: publicSummary}
    })
    const {slug, name, type, summary, description, tags, priceFen, cover, featured, sortOrder, version} = p
    return [{slug, name, type, summary, description, tags, priceFen, cover, featured, sortOrder, version, pinned:p.pinned===true, category: category.name, contents}]
  }).sort((a,b) => Number(b.pinned) - Number(a.pinned) || a.sortOrder - b.sortOrder || a.slug.localeCompare(b.slug))
  return {items, categories: active.map(({id,name}) => ({id,name}))}
}

export type Catalog = ReturnType<typeof publicCatalog>
export type Work = Catalog["items"][number]
export function filterWorks(items: Work[], term: string, category: string, sort: string) {
  const query = term.trim().toLowerCase()
  const results = items.filter(p =>
    (!category || p.category === category) &&
    [p.name,p.summary,p.category,...p.tags,...p.contents.map(c=>c.name)].join(" ").toLowerCase().includes(query))
  if (sort === "featured") return results.filter(p => p.featured)
  if (sort === "asc" || sort === "desc") results.sort((a,b)=>(a.priceFen-b.priceFen)*(sort === "asc" ? 1 : -1))
  return results
}
export function price(fen: number) {
  return "¥" + (fen / 100).toFixed(fen % 100 ? 2 : 0)
}
