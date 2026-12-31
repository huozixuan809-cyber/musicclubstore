import {storage} from '../server/db.mjs'
import {makeOwner} from '../server/auth.mjs'
const db=await storage()
try{
  await makeOwner(db,process.argv[2])
  console.log('已设置首位站主，请重新登录。')
}finally{await db.close?.()}
