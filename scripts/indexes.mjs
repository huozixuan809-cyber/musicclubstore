import {storage} from '../server/db.mjs'
const db=await storage()
if(db.local)throw Error('尚未设置 MONGODB_URI，未连接 Atlas')
console.log('订单、幂等、核销、用户、会话及限频索引已初始化。商品与合集使用内置 _id 唯一索引。')
await db.close()
