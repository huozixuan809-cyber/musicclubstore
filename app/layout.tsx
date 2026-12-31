import "./globals.css"
import {site} from "@/lib/site"
export const metadata = {title:site.name+" · "+site.brand, description:site.bio,icons:{icon:"/app-icon.png"}}
export default function Layout({children}:{children:React.ReactNode}) {
  return <html lang="zh-CN"><body>{children}</body></html>
}
