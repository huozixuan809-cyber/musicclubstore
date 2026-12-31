export function isShowcase(){
  return process.env.STOREFRONT_SHOWCASE==="1" ||
    (process.env.VERCEL==="1" && !process.env.MONGODB_URI)
}
