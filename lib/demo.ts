import type { Product, Resource, Category } from "./catalog"

export const categories: Category[] = ["自然白噪音","人声陪伴","沉浸场景"].map((name,i)=>({
  name,id:String(i),sortOrder:i,status:"ACTIVE"
}))
const data: [string,string,string,string,number,string][] = [
  ["rain","雨夜耳语","窗边雨声与轻柔耳语，陪你慢慢入眠。","细雨敲窗、翻书声和轻声晚安，从傍晚的第一滴雨，到万籁俱静的深夜。",1990,"1"],
  ["cafe","深夜咖啡馆","暖灯下的咖啡香，杯盏轻碰与低语。","从磨豆、手冲到邻桌轻声交谈，收录咖啡馆里细碎的生活声响，适合阅读时聆听。",2990,"2"],
  ["sea","月光潮汐","海风拂过耳边，听潮水漫过沙岸。","近岸浪花、远处潮声和夜风交替，保留海边长夜自然起落的节奏。",1500,"0"],
  ["sakura","花与晚风","从樱花树下的轻声絮语，到海边的晚风。","沿着春日小径走向海边，把花下低语和夜晚的潮声放在同一个套餐里。",3500,"1"]
]
export const resources: Resource[] = data.map(([id,name,summary])=>({
  id,publicName:id==="sakura"?"樱下私语":name,publicSummary:id==="sakura"?"花瓣落下时的轻声独白与衣料摩擦声。":summary,status:"ACTIVE"
}))
export const products: Product[] = data.map(([slug,name,summary,description,priceFen,categoryId],i)=>({
  slug,name,summary,description,priceFen,categoryId,cover:"/art/"+slug+".webp",
  tags:[categories[Number(categoryId)].name,"ASMR"],featured:true,sortOrder:i,version:1,status:"PUBLISHED",
  type:i===3?"BUNDLE":"SINGLE",resourceIds:i===3?[slug,"sea"]:[slug]
}))
products.push({...products[0],slug:"night-set",name:"深夜陪伴三部曲",type:"BUNDLE",cover:"/art/night.webp",
  resourceIds:["rain","cafe","sea"],summary:"雨声、咖啡馆和海浪，三种夜晚一次收藏。",description:"随心情选择耳边的声音。三套主题可分别加入对应的网盘群。",
  featured:false,priceFen:4900,sortOrder:4,categoryId:"2",tags:["自然","人声","场景"]})

export const showcaseProducts: Product[] = [
  ...products,
  ...([
    ["train","雪夜列车","车轮轻响，远处的雪山和灯火缓缓掠过。","2",2290],
    ["forest","林间流萤","听晚风穿过枝叶，溪水伴着虫鸣入夜。","0",1690],
    ["library","星夜书房","书页翻动，窗边有人轻声读着睡前故事。","1",2590]
  ] as const).map(([slug,name,summary,categoryId,priceFen],i):Product=>({
    ...products[0],slug,name,summary,description:summary,categoryId,priceFen,
    cover:"/art/"+slug+".webp",resourceIds:[slug],featured:false,sortOrder:5+i,
    tags:[categories[Number(categoryId)].name,"ASMR"]
  }))
]
export const showcaseResources: Resource[] = [
  ...resources,
  ...showcaseProducts.slice(products.length).map(p=>({
    id:p.slug,publicName:p.name,publicSummary:p.summary,status:"ACTIVE" as const
  }))
]
