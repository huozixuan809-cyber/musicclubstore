import {test} from "node:test"
import assert from "node:assert/strict"
import {publicCatalog, filterWorks, price} from "../lib/catalog.ts"
import {products,resources,categories} from "../lib/demo.ts"
const {items}=publicCatalog(products,resources,categories)
test("published products and bundle order",()=>{
  assert.equal(items.length,5)
  assert.deepEqual(items.at(-1).contents.map(c=>c.name),["雨夜耳语","深夜咖啡馆","月光潮汐"])
})
test("no private document or template fields",()=>{
  const secret={groupUrl:"secret",privateQrKey:"secret",groupNo:"secret",internalNotes:"secret"}
  const result=publicCatalog(products.map(p=>({...p,...secret})),resources.map(r=>({...r,...secret})),categories.map(c=>({...c,...secret})))
  assert.equal(result.items.length,5)
  assert.ok(!JSON.stringify(result).includes("secret"))
})
test("hidden, invalid or incomplete products cannot be ordered",()=>{
  for (const changes of [{status:"DRAFT"},{status:"ARCHIVED"},{priceFen:0.1},{priceFen:-1},{resourceIds:["rain","sea"]},{type:"BUNDLE",resourceIds:["rain","rain"]},{type:"BUNDLE",resourceIds:["rain","invalid"]}]){
    assert.equal(publicCatalog([{...products[0],...changes}],resources,categories).items.length,0)
  }
  assert.equal(publicCatalog(products,[],categories).items.length,0)
  assert.equal(publicCatalog(products,resources,[]).items.length,0)
})
test("category, keyword, featured and price ordering",()=>{
  assert.equal(filterWorks(items," AsMr ","人声陪伴","featured").length,2)
  assert.equal(filterWorks(items,"潮汐","","asc")[0].slug,"sea")
  assert.equal(filterWorks(items,"","","desc")[0].priceFen,4900)
  assert.equal(items[0].slug,"rain")
  assert.equal(price(1990),"¥19.90")
  assert.equal(price(1500),"¥15")
})
