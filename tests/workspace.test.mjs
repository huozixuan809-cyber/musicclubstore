import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync,readFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {localDB,databaseName} from '../server/db.mjs'
import {makeOwner} from '../server/auth.mjs'
import {handle} from '../server/api.mjs'
import {published} from '../server/shop.mjs'
const origin='http://localhost:3000'
process.env.APP_URL=origin
test('database guard rejects wrong project, target mismatch and fallback',()=>{
  const env={MONGODB_URI:'mongodb+srv://test.example.org/',MONGODB_DB_NAME:'musicclubstore_dev'}
  assert.equal(databaseName(env),'musicclubstore_dev')
  assert.throws(()=>databaseName({...env,MONGODB_DB_NAME:'old_project'}))
  assert.throws(()=>databaseName({...env,MONGODB_URI:env.MONGODB_URI+'old_project'}))
  assert.throws(()=>databaseName({...env,VERCEL_ENV:'production'}))
  assert.throws(()=>databaseName({...env,VERCEL_ENV:'preview'}))
  assert.equal(databaseName({...env,VERCEL_ENV:'production',MONGODB_DB_NAME:'musicclubstore'}),'musicclubstore')
})
async function fixture(t){
  const dir=mkdtempSync(tmpdir()+'/musicclub-test-')
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  const db=localDB(dir)
  const call=async(path,data,cookie='',status=200,method=data?'POST':'GET',headers={})=>{
    const res=await handle(new Request(origin+'/api/v1/'+path,{method,headers:{...headers,origin,cookie,'content-type':'application/json'},body:JSON.stringify(data)}),db)
    const payload=await res.json()
    assert.equal(res.status,status,path+' '+payload?.message)
    return {...payload,cookie:res.headers.get('set-cookie')?.split(';')[0]}
  }
  const token=()=>readFileSync(dir+'/mailbox.txt','utf8').trim().split('#').at(-1).split('\n')[0]
  const password='local-test-password'
  async function account(email,owner=false){
    await call('auth/register',{email,password,confirm:password,role:'OWNER',agree:true})
    if(owner)await assert.rejects(()=>makeOwner(db,email))
    await call('auth/verify-email',{token:token()})
    await call('auth/verify-email',{token:token()},'',400)
    if(owner)await makeOwner(db,email)
    return call('auth/login',{email,password})
  }
  return {call,db,token,account,password}
}
test('verification, login, profile, email change, reset and logout revoke sessions',async t=>{
  const {call,db,token,account,password}=await fixture(t)
  const u=await account('New@Example.com')
  assert.equal(u.role,'USER')
  assert.equal(u.email,'new@example.com')
  await call('admin/dashboard',undefined,u.cookie,403)
  await call('users/me',{nickname:'Test',email:'changed@example.com',password,role:'OWNER',phone:'01234567890'},u.cookie,200,'PATCH')
  const before=await call('users/me',undefined,u.cookie)
  assert.equal(before.email,u.email)
  assert.equal(before.role,'USER')
  await call('auth/verify-email',{token:token()})
  assert.equal((await call('users/me',undefined,u.cookie)).id,undefined)
  const email='changed@example.com'
  const v=await call('auth/login',{email,password})
  await call('auth/forgot-password',{email})
  const changed=password+'new'
  await call('auth/reset-password',{token:token(),password:changed,confirm:changed})
  await call('auth/login',{email,password},'',401)
  assert.equal((await call('users/me',undefined,v.cookie)).id,undefined)
  const w=await call('auth/login',{email,password:changed})
  await call('auth/logout',{},w.cookie)
  assert.equal((await call('users/me',undefined,w.cookie)).id,undefined)
  assert.ok(!JSON.stringify(await db.list('users')).includes(password))
})
test('owner edits, pinned order, private fields, duplicate and stale writes, disabling and support',async t=>{
  const {db,account,call,password}=await fixture(t)
  const owner=await account('owner@example.com',true)
  const buyer=await account('buyer@example.com')
  await assert.rejects(()=>makeOwner(db,buyer.email))
  const cookie=owner.cookie
  const {products,resources,settings}=await call('admin/dashboard',undefined,cookie)
  const product={...products.at(-1),priceFen:8899,pinned:true}
  await call('admin/products',product,buyer.cookie,403)
  await call('admin/products',product,cookie)
  await call('admin/products',product,cookie,409)
  await call('admin/resources',{...resources[0],groupNo:'private-no',groupUrl:'https://example.com/private',instructions:'private-help'},cookie)
  await call('admin/settings',{...settings,alipay:{enabled:true}},cookie,400)
  await call('admin/settings',{...settings,announcement:'今天开张',alipay:{note:'private-payment'}},cookie)
  const catalog=await published(db)
  assert.equal(catalog.items[0].priceFen,8899)
  assert.equal(catalog.site.announcement,'今天开张')
  assert.ok(!JSON.stringify(catalog).includes('private'))
  await call('admin/users',{id:buyer.id,role:'SUPPORT'},cookie)
  assert.equal((await call('users/me',undefined,buyer.cookie)).id,undefined)
  const support=await call('auth/login',{email:buyer.email,password})
  const masked=await call('admin/dashboard',undefined,support.cookie)
  assert.equal(masked.resources,undefined)
  assert.ok(!JSON.stringify(masked).includes(owner.email))
  await call('admin/settings',settings,support.cookie,403)
  await call('admin/users',{id:buyer.id,role:'SUPPORT',disabled:true},cookie)
  await call('admin/dashboard',undefined,support.cookie,403)
  await call('auth/login',{email:buyer.email,password},'',401)
  assert.ok((await db.list('operationLogs')).length>=6)
})
test('private images denied and cross-origin writes rejected',async t=>{
  const {db}=await fixture(t)
  await db.write([['media',{_id:'example',kind:'delivery',content:'AAAA'}]])
  const response=await handle(new Request(origin+'/api/v1/media/example'),db)
  assert.equal(response.status,404)
  const req=new Request(origin+'/api/v1/auth/register',{method:'POST',headers:{origin:'https://example.com'}})
  assert.equal((await handle(req,db)).status,403)
})
test('real image upload and download enforce media purpose and roles',async t=>{
  const {db,account,call}=await fixture(t)
  const owner=await account('owner@example.com',true)
  const buyer=await account('reader@example.com')
  async function upload(kind,user,data=readFileSync('public/art/avatar.webp')){
    return handle(new Request(origin+'/api/v1/media',{method:'POST',body:data,headers:{origin,cookie:user.cookie,'content-length':String(data.length),'x-image-kind':kind}}),db)
  }
  assert.equal((await upload('delivery',buyer)).status,403)
  assert.equal((await upload('avatar',buyer,Buffer.from('invalid'))).status,400)
  const res=await upload('delivery',owner)
  assert.equal(res.status,200)
  const {url}=await res.json()
  for(const [user,status] of [[buyer,404],[owner,200]]){
    const image=await handle(new Request(origin+url,{headers:{cookie:user.cookie}}),db)
    assert.equal(image.status,status)
    assert.match(image.headers.get('cache-control'),/no-store/)
  }
  const state=await call('admin/dashboard',undefined,owner.cookie)
  await call('admin/products',{...state.products[0],cover:url},owner.cookie,400)
  await call('admin/resources',{...state.resources[0],privateQrKey:url},owner.cookie)
  assert.ok(!JSON.stringify(await published(db)).includes(url))
})
test('creating and ordering catalog members persists across local reopens',async t=>{
  const {db,account,call}=await fixture(t)
  const {cookie}=await account('o@example.com',true)
  const dash=()=>call('admin/dashboard',undefined,cookie)
  const {products}=await dash()
  await call('admin/categories',{name:'新分类',status:'ACTIVE'},cookie)
  await call('admin/resources',{publicName:'新合集',publicSummary:'介绍',provider:'百度网盘',groupNo:'001122',status:'ACTIVE'},cookie)
  const state=await dash()
  const resource=state.resources.find(x=>x.publicName==='新合集')
  const category=state.categories.find(x=>x.name==='新分类')
  await call('admin/products',{...products[0],slug:'new',name:'新作品',rev:0,resourceIds:[resource.id],categoryId:category.id},cookie)
  const rows=(await dash()).products
  const items=[rows.find(p=>p.slug==='new'),...rows.filter(p=>p.slug!=='new')].map(({slug,rev})=>({slug,rev}))
  await call('admin/reorder',{items},cookie)
  const catalog=await published(localDB(db.dir))
  assert.equal(catalog.items[0].name,'新作品')
  assert.equal(catalog.items[0].contents[0].name,'新合集')
  await call('admin/resources',{...resource,status:'ARCHIVED'},cookie)
  assert.equal((await published(db)).items.length,5)
})
test('local preview uses the same server handlers and only seeds an owner once',async t=>{
  const {route,setup,origin}=await import('../scripts/local.mjs')
  const {db,call}=await fixture(t)
  const credentials=await setup(db)
  assert.equal(await setup(db),undefined)
  const {cookie}=await call('auth/login',credentials)
  const get=(path,cookie='')=>route(db,new Request(origin+path,{headers:{cookie}}))
  assert.equal((await get('/admin')).status,302)
  assert.equal((await get('/admin',cookie)).status,200)
  assert.equal((await get('/products/rain')).status,200)
  assert.equal((await get('/products/not-a-product')).status,404)
  assert.equal((await get('/.musicclub-local/mailbox.txt')).status,404)
  assert.ok(!(await (await get('/')).text()).includes(credentials.password))
})

async function orderFixture(t){
  const {call,db,account,password}=await fixture(t)
  const owner=await account('owner@orders.test',true)
  const buyer=await account('buyer@orders.test')
  const dashboard=()=>call('admin/dashboard',undefined,owner.cookie)
  const {settings}=await dashboard()
  const qr='/api/v1/media/pay'
  await db.write([['media',{_id:'pay',kind:'payment',content:'AAAA'}]])
  const configure=async(enabled=true)=>{
    const pay={enabled,qr,note:'payment only'}
    await call('admin/settings',{...(await dashboard()).settings,alipay:pay,wechat:pay},owner.cookie)
  }
  const submit=(key,options={},status=200,user=buyer)=>call('orders',{
    productId:'night-set',productVersion:1,transactionId:' 000987654321 ',channel:'ALIPAY',...options
  },user.cookie,status,'POST',{'idempotency-key':key})
  const review=(no,action='approve',data={},status=200,user=owner)=>
    call('admin/orders/'+no+'/'+action,data,user.cookie,status)
  const read=(no,user=buyer,status=200)=>call('orders/'+no,undefined,user.cookie,status)
  return {call,db,owner,buyer,dashboard,configure,submit,review,read,account,password,qr,settings}
}

test('purchase requires verification and configured channels, protects payment images and preserves snapshot',async t=>{
  const {call,db,owner,buyer,dashboard,configure,submit,read,qr}=await orderFixture(t)
  const image=async(cookie='')=>(await handle(new Request(origin+qr,{headers:{cookie}}),db)).status
  const purchase=()=>call('purchase/night-set',undefined,buyer.cookie)
  assert.equal((await purchase()).methods.length,0)
  assert.equal(await image(buyer.cookie),404)
  await submit('no-method',{},409)
  await configure()
  const page=await purchase()
  assert.equal(page.methods.length,2)
  assert.equal(page.email,'b***@orders.test')
  assert.equal(await image(),404)
  assert.equal(await image(buyer.cookie),200)
  const {route}=await import('../scripts/local.mjs')
  const guest=await route(db,new Request(origin+'/purchase/night-set'))
  assert.equal(new URL(guest.headers.get('location')).searchParams.get('next'),'/purchase/night-set')
  await call('purchase/night-set',undefined,'',401)
  const email='unverified@orders.test',password='local-password'
  await call('auth/register',{email,password,confirm:password,agree:true})
  const unverified=await call('auth/login',{email,password})
  await submit('not-verified',{},403,unverified)
  assert.equal(await image(unverified.cookie),404)
  for(const transactionId of [' ','a\nb','1'.repeat(129),123])await submit('bad-input',{transactionId},400)
  await submit('old-price',{productVersion:0},409)
  assert.equal((await db.list('orders')).length,0)
  const {orderNo}=await submit('new-order',{amountFen:1,userId:owner.id,paymentStatus:'PAID'})
  const {products}=await dashboard()
  const item=products.find(p=>p.slug==='night-set')
  await call('admin/products',{...item,name:'新版',priceFen:200,status:'ARCHIVED'},owner.cookie)
  await submit('archived',{},409)
  await configure(false)
  assert.equal(await image(buyer.cookie),404)
  assert.equal((await submit('new-order')).orderNo,orderNo)
  const row=await read(orderNo)
  assert.equal(row.paymentStatus,'PENDING_REVIEW')
  assert.equal(row.amountFen,4900)
  assert.equal(row.productSnapshot.contents.length,3)
  assert.equal(row.productSnapshot.name,'深夜陪伴三部曲')
  assert.equal(row.transactionIdRaw,' 000987654321 ')
  await read(orderNo,owner,404)
  await read(orderNo+'/delivery',buyer,404)
  await call('admin/orders/'+orderNo+'/deliver',{},owner.cookie,409)
})

test('concurrent retries, duplicate detection, single redemption and indexed admin filters',async t=>{
  const {call,db,owner,buyer,dashboard,configure,submit,read,review}=await orderFixture(t)
  await configure()
  const [first,retry]=await Promise.all([submit('same-key'),submit('same-key')])
  assert.equal(first.orderNo,retry.orderNo)
  const second=await submit('other-key',{transactionId:'000987654321'},200,owner)
  const third=await submit('different',{channel:'WECHAT'})
  const list=query=>call('admin/orders?'+query,undefined,owner.cookie)
  for(const q of [first.orderNo,'000987654321',buyer.id,buyer.email]){
    const rows=await list('q='+encodeURIComponent(q))
    assert.ok(rows.items.some(r=>r.orderNo===first.orderNo && r.duplicate))
  }
  assert.equal((await list('channel=WECHAT&paymentStatus=PENDING_REVIEW&productId=night-set')).total,1)
  assert.equal((await list('from=2099-01-01')).total,0)
  assert.equal((await list('to=2000-01-01')).total,0)
  assert.equal((await call('orders',undefined,buyer.cookie)).total,2)
  const approve=no=>handle(new Request(origin+'/api/v1/admin/orders/'+no+'/approve',{method:'POST',
    headers:{cookie:owner.cookie,origin,'content-type':'application/json'},body:'{}'}),db)
  const results=await Promise.all([approve(first.orderNo),approve(second.orderNo)])
  assert.deepEqual(results.map(r=>r.status).sort(),[200,409])
  const same=await Promise.all([approve(third.orderNo),approve(third.orderNo)])
  assert.deepEqual(same.map(r=>r.status).sort(),[200,409])
  const row=await read(third.orderNo)
  assert.equal(row.paymentStatus,'PAID')
  assert.equal(row.deliveryStatus,'PENDING')
  await read(third.orderNo+'/delivery',buyer,404)
  await review(third.orderNo,'reject',{rejectionReason:'太迟'},409)
  const {stats}=await dashboard()
  assert.equal(stats.waiting,2)
  assert.equal(stats.pending,1)
  assert.equal(stats.paidFen,9800)
  assert.equal((await db.list('operationLogs')).filter(l=>l.action==='admin/orders/approve').length,2)
})

test('support cannot review, rejection keeps internal notes private and allows corrected registration',async t=>{
  const {owner,buyer,submit,review,read,call,configure,account,password}=await orderFixture(t)
  await configure()
  const user=await account('support@orders.test')
  await call('admin/users',{id:user.id,role:'SUPPORT'},owner.cookie)
  const support=await call('auth/login',{email:user.email,password})
  const {orderNo}=await submit('reject-me',{buyerRemark:'买家备注'})
  const adminPath='admin/orders/'+orderNo
  await call(adminPath,undefined,buyer.cookie,403)
  await review(orderNo,'approve',{},403,support)
  await review(orderNo,'reject',{rejectionReason:' '},400)
  await review(orderNo,'reject',{rejectionReason:'请核对交易单号',internalNotes:'内部使用'})
  const row=await read(orderNo)
  assert.equal(row.paymentStatus,'REJECTED')
  assert.equal(row.rejectionReason,'请核对交易单号')
  assert.equal(row.internalNotes,undefined)
  assert.equal(row.reviewedBy,undefined)
  const masked=JSON.stringify(await call(adminPath,undefined,support.cookie))
  for(const value of [buyer.email,'内部使用','买家备注','000987654321'])assert.ok(!masked.includes(value))
  const corrected=await submit('corrected',{transactionId:'009900'})
  assert.notEqual(orderNo,corrected.orderNo)
  assert.equal((await read(orderNo)).transactionIdRaw,row.transactionIdRaw)
})

test('bundle delivery is atomic, private, versioned and independent of future template changes',async t=>{
  const {call,db,owner,buyer,configure,submit,review,read,account,password}=await orderFixture(t)
  await configure()
  const other=await account('other@orders.test')
  const {orderNo}=await submit('send-first')
  const path='admin/orders/'+orderNo
  const get=()=>call(path+'/delivery',undefined,owner.cookie)
  const mine=()=>read(orderNo+'/delivery')
  const myResources=()=>call('orders/resources',undefined,buyer.cookie)
  const qr='/api/v1/media/testgroup'
  await db.write([['media',{_id:'testgroup',kind:'delivery',content:'AAAA'}]])
  const image=async(url,user)=>handle(new Request(origin+url,{headers:{cookie:user.cookie}}),db)
  await review(orderNo)
  const draft=await get()
  assert.deepEqual(draft.items.map(i=>i.id),['rain','cafe','sea'])
  draft.items[0].groupNo='DEMO001'
  draft.items[1].privateQrKey=qr
  draft.items[2].groupUrl='javascript:alert(1)'
  await review(orderNo,'deliver',draft,400)
  draft.items[2].groupUrl=''
  assert.match((await review(orderNo,'deliver',draft,400)).message,/月光潮汐/)
  draft.items[2].groupUrl='https://example.org/demo'
  assert.match((await review(orderNo,'deliver',{...draft,items:draft.items.slice(1)},400)).message,/雨夜耳语/)
  await review(orderNo,'deliver',{...draft,items:[...draft.items].reverse()},400)
  assert.equal((await image(qr+'?order='+orderNo+'&v=1',buyer)).status,404)
  assert.equal((await myResources()).orders.length,0)
  const write=db.write
  db.write=changes=>write([...changes,['orders',{_id:orderNo,rev:999}]])
  await review(orderNo,'deliver',draft,409)
  db.write=write
  assert.equal((await db.list('orderDeliveries')).length,0)
  assert.equal((await db.list('deliveryVersions')).length,0)
  assert.equal((await read(orderNo)).deliveryStatus,'PENDING')
  await call('admin/users',{id:other.id,role:'SUPPORT'},owner.cookie)
  const support=await call('auth/login',{email:other.email,password})
  await review(orderNo,'deliver',draft,403,support)
  await call('admin/orders/revenue',undefined,support.cookie,403)
  const send=()=>handle(new Request(origin+'/api/v1/'+path+'/deliver',{method:'POST',
    headers:{origin,cookie:owner.cookie,'content-type':'application/json'},body:JSON.stringify(draft)}),db)
  assert.deepEqual((await Promise.all([send(),send()])).map(r=>r.status).sort(),[200,409])
  assert.equal((await db.list('orderDeliveries')).length,1)
  assert.equal((await read(orderNo)).deliveryStatus,'DELIVERED')
  const record=await mine()
  assert.equal(record.items.length,3)
  assert.equal(record.items[0].groupNo,'DEMO001')
  assert.equal((await myResources()).orders[0].items.length,3)
  assert.equal((await image(record.items[1].qr,buyer)).status,200)
  assert.equal((await image(record.items[1].qr,support)).status,404)
  await read(orderNo+'/delivery',support,404)
  await call(path+'/delivery',undefined,support.cookie,403)
  const resource=await db.get('deliveryResources','rain')
  await call('admin/resources',{...resource,groupNo:'NEW-TEMPLATE'},owner.cookie)
  assert.equal((await mine()).items[0].groupNo,'DEMO001')
  const second=await submit('send-next',{transactionId:'002222'})
  await review(second.orderNo)
  const next=await call('admin/orders/'+second.orderNo+'/delivery',undefined,owner.cookie)
  assert.equal(next.items[0].groupNo,'NEW-TEMPLATE')
  await review(second.orderNo,'deliver',{...draft,items:[next.items[0],...draft.items.slice(1)]})
  const update=await get()
  update.items[1].privateQrKey=''
  update.items[1].groupNo='DEMO002'
  await review(orderNo,'revise-delivery',update,400)
  update.reason='测试旧码失效'
  await review(orderNo,'revise-delivery',update)
  await review(orderNo,'revise-delivery',update,409)
  assert.equal((await image(record.items[1].qr,buyer)).status,404)
  assert.equal((await mine()).items[1].groupNo,'DEMO002')
  assert.ok(!JSON.stringify(await mine()).includes(update.reason))
  assert.equal((await get()).history.length,2)
  assert.equal((await read(second.orderNo+'/delivery')).version,1)
  const logs=(await db.list('operationLogs')).filter(l=>l.targetId===orderNo)
  assert.equal(logs.filter(l=>l.action==='admin/orders/deliver').length,1)
  assert.equal(logs.find(l=>l.version===2).reason,update.reason)
  assert.ok(!JSON.stringify(logs).includes('DEMO002'))
  assert.ok(!JSON.stringify(await published(db)).includes('NEW-TEMPLATE'))
})

test('product income uses paid snapshot prices once per order even after delivery or repricing',async t=>{
  const {call,owner,buyer,configure,submit,review,dashboard}=await orderFixture(t)
  await configure()
  const bundle=await submit('paid-bundle')
  await review(bundle.orderNo)
  const single=await submit('paid-single',{productId:'rain',transactionId:'00000042'})
  await review(single.orderNo)
  await review(single.orderNo,'deliver',{version:0,items:[{id:'rain',provider:'百度网盘',groupNo:'TEST'}]})
  await submit('pending-single',{productId:'rain',transactionId:'43'})
  const rejected=await submit('rejected-item',{productId:'rain',transactionId:'44'})
  await review(rejected.orderNo,'reject',{rejectionReason:'请核对'})
  const rain=(await dashboard()).products.find(p=>p.slug==='rain')
  await call('admin/products',{...rain,priceFen:999,status:'ARCHIVED'},owner.cookie)
  await call('admin/orders/revenue',undefined,buyer.cookie,403)
  const {items}=await call('admin/orders/revenue',undefined,owner.cookie)
  assert.equal(items.reduce((v,item)=>v+item.paidFen,0),6890)
  assert.equal(items.find(item=>item.id==='rain').paidFen,1990)
  assert.equal(items.find(item=>item.id==='night-set').count,1)
  assert.equal(items.find(item=>item.id==='cafe').paidFen,0)
})
