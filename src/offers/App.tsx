import {useEffect,useMemo,useRef,useState} from 'react'
import QRCode from 'qrcode'
import {Html5Qrcode} from 'html5-qrcode'
import {BackupBar} from '../BackupBar'
import {loadStore,saveStore} from './storage'
import {branchLabel,makeCode,newId,type BenefitType,type BranchId,type Offer,type OfferBranch,type MenuItem,type OfferCode,type OffersStore} from './types'
import {MENU,menuCategoriesOf} from './menu'
import {BASEET_LOGO} from './logo'
import {cloudAccess} from '../cloudSync'
import CashierApp from './CashierApp'

const today=()=>new Date().toISOString().slice(0,10)
const fmtDate=(iso:string)=>iso?new Date(iso).toLocaleString('ar-SA',{dateStyle:'medium',timeStyle:'short'}):'—'
function extractCode(text:string){try{const u=new URL(text);return (u.searchParams.get('code')||text).trim().toUpperCase()}catch{return text.trim().toUpperCase()}}

const benefitLabel=(o:Offer)=>o.benefitType==='free'&&o.itemName?`${o.itemName} مجانًا`:o.benefitType==='discount'?`خصم ${o.discountValue||0}${o.discountUnit==='sar'?' ريال':'%'}${o.itemName?` على ${o.itemName}`:''}`:o.title
function QrImg({code}:{code:string}){
 const [src,setSrc]=useState('')
 useEffect(()=>{QRCode.toDataURL(code,{width:320,margin:2}).then(setSrc).catch(()=>{})},[code])
 return src?<img className="o-qr" src={src} alt={code}/>:<div className="o-qr"/>
}
const loadImage=(src:string)=>new Promise<HTMLImageElement>((resolve,reject)=>{const img=new Image();img.onload=()=>resolve(img);img.onerror=reject;img.src=src})
async function codePng(code:OfferCode,offer?:Offer){
 const [logo,qr]=await Promise.all([loadImage(BASEET_LOGO),QRCode.toDataURL(code.code,{width:720,margin:2}).then(loadImage)])
 const canvas=document.createElement('canvas');canvas.width=1080;canvas.height=1350
 const ctx=canvas.getContext('2d');if(!ctx)throw new Error('canvas')
 ctx.fillStyle='#ffffff';ctx.fillRect(0,0,1080,1350)
 ctx.fillStyle='#a80000';ctx.fillRect(0,0,1080,30);ctx.fillRect(0,1320,1080,30)
 ctx.strokeStyle='#a80000';ctx.lineWidth=6;ctx.strokeRect(36,52,1008,1246)
 const logoW=620,logoH=logoW*logo.naturalHeight/logo.naturalWidth
 ctx.drawImage(logo,(1080-logoW)/2,72,logoW,logoH)
 ctx.textAlign='center';ctx.fillStyle='#a80000';ctx.font='700 76px Arial, sans-serif';ctx.fillText('عرض خاص',540,505)
 ctx.fillStyle='#333333';ctx.font='400 42px Arial, sans-serif';ctx.fillText('قدّم هذا الكود للكاشير للاستفادة من العرض',540,565)
 ctx.drawImage(qr,260,590,560,560)
 ctx.fillStyle='#111111';ctx.font='700 54px monospace';ctx.fillText(code.code,540,1218)
 ctx.fillStyle='#555555';ctx.font='400 38px Arial, sans-serif'
 ctx.fillText(`${offer?branchLabel(offer.branch):'الكل — أي فرع'}${offer?.expires?` · ينتهي ${offer.expires}`:''}`,540,1270)
 return new Promise<Blob>((resolve,reject)=>canvas.toBlob(blob=>blob?resolve(blob):reject(new Error('png')),'image/png'))
}

export default function App(){
 if(cloudAccess()?.role==='cashier')return <CashierApp/>
 const isOwner=cloudAccess()?.role==='owner'
 const [store,setStore]=useState<OffersStore>(()=>loadStore())
 const [form,setForm]=useState({title:'',description:'',advertiser:'',campaign:'',branch:'all' as OfferBranch,expires:'',count:20,itemId:'',benefitType:'free' as BenefitType,discountValue:20,discountUnit:'percent' as 'percent'|'sar'})
 const [selected,setSelected]=useState('')
 const [branch,setBranch]=useState<BranchId>('wasita')
 const [input,setInput]=useState(()=>extractCode(new URLSearchParams(location.search).get('code')||''))
 const [viaLink,setViaLink]=useState(()=>!!new URLSearchParams(location.search).get('code'))
 const [msg,setMsg]=useState('')
 const [scanning,setScanning]=useState(false)
 const [exporting,setExporting]=useState('')
 const [itemForm,setItemForm]=useState({id:'',name:'',price:'',category:'الشاورما'})
 const menu=store.menu??MENU
 const menuCategories=menuCategoriesOf(menu)
 const scanner=useRef<Html5Qrcode|null>(null)
 function update(next:OffersStore){setStore(next);saveStore(next)}
 const offerById=useMemo(()=>new Map(store.offers.map(o=>[o.id,o])),[store])
 const found=store.codes.find(c=>c.code===extractCode(input))
 const foundOffer=found?offerById.get(found.offerId):undefined
 const stats=(offerId:string)=>{const cs=store.codes.filter(c=>c.offerId===offerId);return{total:cs.length,used:cs.filter(c=>c.usedAt).length,left:cs.filter(c=>!c.usedAt).length}}
 const advertisers=useMemo(()=>{const m=new Map<string,{total:number;used:number;wasita:number;beirut:number}>();for(const o of store.offers){const k=`${o.advertiser||'بدون معلن'}${o.campaign?` — ${o.campaign}`:''}`;const v=m.get(k)||{total:0,used:0,wasita:0,beirut:0};const s=stats(o.id);v.total+=s.total;v.used+=s.used;for(const c of store.codes.filter(c=>c.offerId===o.id&&c.usedAt)){if(c.usedBranch==='wasita')v.wasita++;if(c.usedBranch==='beirut')v.beirut++}m.set(k,v)}return[...m.entries()]},[store])
 const usedCodes=store.codes.filter(c=>c.usedAt).sort((a,b)=>b.usedAt.localeCompare(a.usedAt))

 function create(){
  const item=menu.find(x=>x.id===form.itemId)
  if(!form.title.trim()&&!item){setMsg('اختر صنفًا من المنيو أو اكتب اسم العرض');return}
  if(form.benefitType!=='general'&&!item){setMsg('اختر الصنف للكود المجاني/الخصم');return}
  const count=Math.min(500,Math.max(1,Number(form.count)||1))
  const autoTitle=form.benefitType==='free'&&item?`${item.name} مجانًا`:form.benefitType==='discount'&&item?`خصم ${form.discountValue}${form.discountUnit==='sar'?' ريال':'%'} على ${item.name}`:item?.name||''
  const offer:Offer={id:newId(),title:form.title.trim()||autoTitle,description:form.description.trim(),advertiser:form.advertiser.trim(),campaign:form.campaign.trim(),branch:form.branch,expires:form.expires,active:true,createdAt:new Date().toISOString(),itemId:item?.id||'',itemName:item?.name||'',itemPrice:item?.price||'',benefitType:form.benefitType,discountValue:Number(form.discountValue)||0,discountUnit:form.discountUnit}
  const existing=new Set(store.codes.map(c=>c.code));const codes:OfferCode[]=[]
  for(let i=0;i<count;i++){const code=makeCode(existing);existing.add(code);codes.push({id:newId('code'),offerId:offer.id,code,usedAt:'',usedBranch:''})}
  update({...store,offers:[offer,...store.offers],codes:[...codes,...store.codes]});setSelected(offer.id);setMsg(`تم إنشاء ${count} كود`);setForm({...form,title:'',description:''})
 }
 function saveItem(){
  const name=itemForm.name.trim(),price=itemForm.price.trim(),category=itemForm.category.trim()||'أصناف أخرى'
  if(!name||!price){setMsg('اكتب اسم الصنف وسعره');return}
  if(itemForm.id){update({...store,menu:menu.map(x=>x.id===itemForm.id?{...x,name,price,category}:x)});setMsg(`تم تعديل: ${name}`)}
  else{const item:MenuItem={id:newId('item'),name,price,category};update({...store,menu:[...menu,item]});setForm(f=>({...f,itemId:item.id}));setMsg(`تمت إضافة: ${name}`)}
  setItemForm({id:'',name:'',price:'',category})
 }
 function deleteItem(x:MenuItem){
  if(!confirm(`حذف «${x.name}» من المنيو؟ الأكواد والعروض السابقة تبقى كما هي.`))return
  update({...store,menu:menu.filter(y=>y.id!==x.id)})
  if(form.itemId===x.id)setForm(f=>({...f,itemId:''}))
  if(itemForm.id===x.id)setItemForm({id:'',name:'',price:'',category:'الشاورما'})
  setMsg(`تم حذف: ${x.name}`)
 }
 function addCodes(o:Offer){const n=Number(prompt('عدد الأكواد الإضافية؟','20'));if(!n||n<1)return;const existing=new Set(store.codes.map(c=>c.code));const codes:OfferCode[]=[];for(let i=0;i<Math.min(500,n);i++){const code=makeCode(existing);existing.add(code);codes.push({id:newId('code'),offerId:o.id,code,usedAt:'',usedBranch:''})}update({...store,codes:[...codes,...store.codes]})}
 function deleteCode(c:OfferCode){
  if(!isOwner)return
  if(!confirm(`حذف الكود ${c.code} نهائيًا؟ لن يعمل بعد الحذف${c.usedAt?' وسيختفي من سجل الاستخدام':''}، ولا يمكن التراجع.`))return
  update({...store,codes:store.codes.filter(x=>x.id!==c.id),codesDeletedAt:new Date().toISOString()})
  if(extractCode(input)===c.code)setInput('')
  setMsg(`تم حذف الكود ${c.code}`)
 }
 function deleteAllCodes(){
  if(!isOwner)return
  const targets=selected?store.codes.filter(c=>c.offerId===selected):store.codes
  if(!targets.length)return
  const used=targets.filter(c=>c.usedAt).length
  const scope=selected?`كل أكواد هذا العرض (${targets.length})`:`كل الأكواد (${targets.length})`
  if(!confirm(`حذف ${scope} نهائيًا؟${used?` منها ${used} مستخدم وستختفي من سجل الاستخدام.`:''} العروض وأصناف المنيو تبقى، ولا يمكن التراجع.`))return
  const ids=new Set(targets.map(c=>c.id))
  update({...store,codes:store.codes.filter(c=>!ids.has(c.id)),codesDeletedAt:new Date().toISOString()})
  if(ids.has(found?.id||''))setInput('')
  setMsg(`تم حذف ${targets.length} كود`)
 }
 function deleteOffer(o:Offer){
  if(!isOwner)return
  const codes=store.codes.filter(c=>c.offerId===o.id)
  const used=codes.filter(c=>c.usedAt).length
  const left=codes.length-used
  if(!confirm(`حذف العرض «${benefitLabel(o)}» نهائيًا؟\nسيُحذف معه ${codes.length} كود (${left} متبقي لن يعمل بعد الحذف${used?`، و${used} مستخدم سيختفي من سجل الاستخدام وتتبع المعلن/الحملة`:''}).\nأصناف المنيو تبقى، ولا يمكن التراجع.`))return
  update({...store,offers:store.offers.filter(x=>x.id!==o.id),codes:store.codes.filter(c=>c.offerId!==o.id),codesDeletedAt:new Date().toISOString()})
  if(selected===o.id)setSelected('')
  if(found?.offerId===o.id)setInput('')
  setMsg(`تم حذف العرض «${benefitLabel(o)}» وأكواده (${codes.length})`)
 }
 function redeem(){
  if(!found||!foundOffer)return
  if(found.usedAt){setMsg('الكود مستخدم سابقًا');return}
  if(!foundOffer.active){setMsg('العرض موقوف');return}
  if(foundOffer.expires&&foundOffer.expires<today()){setMsg('العرض منتهي');return}
  if(foundOffer.branch!=='all'&&foundOffer.branch!==branch){setMsg(`العرض لفرع ${branchLabel(foundOffer.branch)} فقط`);return}
  update({...store,codes:store.codes.map(c=>c.id===found.id?{...c,usedAt:new Date().toISOString(),usedBranch:branch}:c)})
  setMsg(`تم استخدام الكود — ${foundOffer.title}`)
 }
 async function scan(){
  if(scanning){await scanner.current?.stop().catch(()=>{});setScanning(false);return}
  try{const s=new Html5Qrcode('o-reader');scanner.current=s;setScanning(true);await s.start({facingMode:'environment'},{fps:10,qrbox:240},async text=>{setInput(extractCode(text));setViaLink(false);await s.stop().catch(()=>{});setScanning(false)},()=>{})}catch{setScanning(false);setMsg('تعذر فتح الكاميرا — أدخل الرقم يدويًا')}
 }
 function exportCsv(){
  const rows=[['العرض','الصنف','سعر الصنف','نوع الاستفادة','المعلن','الحملة','الفرع المسموح','الكود','الحالة','فرع الاستخدام','وقت الاستخدام']]
  for(const c of store.codes){const o=offerById.get(c.offerId);rows.push([o?.title||'',o?.itemName||'',o?.itemPrice||'',o?benefitLabel(o):'',o?.advertiser||'',o?.campaign||'',o?branchLabel(o.branch):'',c.code,c.usedAt?'مستخدم':'متاح',c.usedBranch?branchLabel(c.usedBranch):'',c.usedAt])}
  const blob=new Blob(['\ufeff'+rows.map(r=>r.map(x=>`"${String(x).replaceAll('"','""')}"`).join(',')).join('\n')],{type:'text/csv'});const a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download='offers-codes.csv';a.click();URL.revokeObjectURL(a.href)
 }
 async function exportCodeImage(c:OfferCode,share:boolean){
  setExporting(c.id)
  try{
   const blob=await codePng(c,offerById.get(c.offerId))
   const file=new File([blob],`baseet-${c.code}.png`,{type:'image/png'})
   if(share&&navigator.canShare?.({files:[file]})){await navigator.share({files:[file],title:'عرض خاص — شاورما بسيط',text:'قدّم هذا الكود للكاشير للاستفادة من العرض'});setMsg('تمت مشاركة صورة الكود')}
   else{const a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download=file.name;a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000);setMsg(share?'المشاركة غير متاحة هنا — نُزّلت صورة الكود':'نُزّلت صورة الكود PNG')}
  }catch(e){if(!(e instanceof DOMException&&e.name==='AbortError'))setMsg('تعذر إنشاء صورة الكود')}
  finally{setExporting('')}
 }
 const filteredCodes=store.codes.filter(c=>!selected||c.offerId===selected)
 const shownCodes=filteredCodes.slice(0,200)

 return <div className="q-app">
  <header className="q-top"><div><h1>العروض والأكواد — شاورما بسيط</h1><p>كود فريد لكل عميل ومعلن/حملة، يُستخدم مرة واحدة ويتتبع مصدر العميل والفرع والوقت</p></div>
  <nav className="q-nav"><a href="./">المحاسبة</a><a href="./cash.html">الكاش</a><a href="./invoices.html">الفواتير</a><a href="./delivery.html">تطبيقات التوصيل</a><a href="./inventory.html">المخزون</a><a href="./hr.html">الموارد البشرية</a><a href="./quality.html">الجودة والصيانة</a><a className="current" href="./offers.html">العروض والأكواد</a></nav></header>
  <BackupBar/>
  {msg&&<p className="o-msg">{msg}</p>}

  <section className="q-section o-redeem"><div className="q-head"><h2>تحقق الكاشير واستخدام الكود</h2></div>
   <div className="q-form inline">
    <label>الفرع<select value={branch} onChange={e=>setBranch(e.target.value as BranchId)}><option value="wasita">الوسيطاء</option><option value="beirut">بيروت (الخزامى)</option></select></label>
    <label>الكود<input value={input} onChange={e=>{setInput(e.target.value.toUpperCase());setViaLink(false)}} placeholder="BASET-XXXX-XXXX" dir="ltr"/></label>
    <button type="button" onClick={scan}>{scanning?'إيقاف الكاميرا':'مسح بالكاميرا'}</button>
   </div>
   <div id="o-reader" className={scanning?'o-reader on':'o-reader'}/>
   {input&&(!found?<p className="q-warn">الكود غير موجود</p>:foundOffer&&(viaLink?<div className="q-card">
     <strong>عرض خاص — شاورما بسيط</strong><span className="q-badge">{found.usedAt?'مستخدم':'متاح'}</span>
     <p>قدّم هذا الكود للكاشير للاستفادة من العرض.</p><p>الفرع: {branchLabel(foundOffer.branch)}{foundOffer.expires?` · ينتهي ${foundOffer.expires}`:''}</p>
     <p><span dir="ltr">{found.code}</span></p>
   </div>:<div className="q-card">
     <strong>{benefitLabel(foundOffer)}</strong><span className="q-badge">{found.usedAt?'مستخدم':'متاح'}</span>
     <p>{foundOffer.description}{foundOffer.itemName?` · الصنف: ${foundOffer.itemName} (سعره ${foundOffer.itemPrice} ريال)`:''}</p><p>المعلن: {foundOffer.advertiser||'—'} · الحملة: {foundOffer.campaign||'—'} · الفرع: {branchLabel(foundOffer.branch)}{foundOffer.expires?` · ينتهي ${foundOffer.expires}`:''}</p>
     {found.usedAt?<p>استُخدم {fmtDate(found.usedAt)} في {branchLabel(found.usedBranch||'all')}</p>:<button type="button" className="o-use" onClick={redeem}>تأكيد استخدام العرض</button>}
   </div>))}
  </section>

  <section className="q-section"><div className="q-head"><h2>إنشاء عرض / حملة معلن</h2><button type="button" onClick={exportCsv}>تصدير CSV</button></div>
   <div className="q-form">
    <label>اسم العرض<input value={form.title} onChange={e=>setForm({...form,title:e.target.value})} placeholder="يُكتب تلقائيًا من الصنف إن تركته فارغًا"/></label>
    <label>الوصف<input value={form.description} onChange={e=>setForm({...form,description:e.target.value})} placeholder="على طلبات الصالة"/></label>
    <label>المعلن / المصدر<input value={form.advertiser} onChange={e=>setForm({...form,advertiser:e.target.value})} placeholder="اسم المعلن أو المنصة"/></label>
    <label>الحملة<input value={form.campaign} onChange={e=>setForm({...form,campaign:e.target.value})} placeholder="سناب — يناير"/></label>
    <label>الصنف من المنيو<select value={form.itemId} onChange={e=>setForm({...form,itemId:e.target.value})}><option value="">بدون صنف محدد</option>{menuCategories.map(cat=><optgroup key={cat} label={cat}>{menu.filter(x=>x.category===cat).map(x=><option key={x.id} value={x.id}>{x.name} — {x.price} ريال</option>)}</optgroup>)}</select></label>
    <label>نوع الكود<select value={form.benefitType} onChange={e=>setForm({...form,benefitType:e.target.value as BenefitType})}><option value="free">الصنف مجانًا (للمعلنين والبلوجرات)</option><option value="discount">خصم على الصنف</option><option value="general">عرض عام</option></select></label>
    {form.benefitType==='discount'&&<><label>قيمة الخصم<input type="number" min="1" value={form.discountValue} onChange={e=>setForm({...form,discountValue:Number(e.target.value)})}/></label><label>وحدة الخصم<select value={form.discountUnit} onChange={e=>setForm({...form,discountUnit:e.target.value as 'percent'|'sar'})}><option value="percent">%</option><option value="sar">ريال</option></select></label></>}
    <label>الفرع<select value={form.branch} onChange={e=>setForm({...form,branch:e.target.value as OfferBranch})}><option value="all">الكل — أي فرع (الوسيطاء أو بيروت)</option><option value="wasita">الوسيطاء</option><option value="beirut">بيروت (الخزامى)</option></select></label>
    <label>تاريخ الانتهاء<input type="date" value={form.expires} onChange={e=>setForm({...form,expires:e.target.value})}/></label>
    <label>عدد الأكواد<input type="number" min="1" max="500" value={form.count} onChange={e=>setForm({...form,count:Number(e.target.value)})}/></label>
   </div>
   <button type="button" className="o-use" onClick={create}>إنشاء الأكواد وQR</button>
  </section>

  <section className="q-section"><div className="q-head"><h2>أصناف المنيو</h2></div>
   <p>اضغط أي صنف لاختياره في نموذج إنشاء الكود أعلاه، أو أضف صنفًا جديدًا وعدّل/احذف الموجود. التعديلات تُحفظ وتتزامن وتدخل النسخة الاحتياطية، والعروض السابقة تبقى بسعرها وقت إنشائها.</p>
   <div className="q-form">
    <label>اسم الصنف<input value={itemForm.name} onChange={e=>setItemForm({...itemForm,name:e.target.value})} placeholder="اسم الصنف"/></label>
    <label>السعر (ريال)<input value={itemForm.price} onChange={e=>setItemForm({...itemForm,price:e.target.value})} placeholder="6 أو 15 / 16"/></label>
    <label>القسم<input value={itemForm.category} onChange={e=>setItemForm({...itemForm,category:e.target.value})} list="o-categories" placeholder="الشاورما"/></label>
    <datalist id="o-categories">{menuCategories.map(cat=><option key={cat} value={cat}/>)}</datalist>
   </div>
   <div className="q-actions"><button type="button" className="o-use" onClick={saveItem}>{itemForm.id?'حفظ تعديل الصنف':'إضافة صنف'}</button>
   {itemForm.id&&<button type="button" onClick={()=>setItemForm({id:'',name:'',price:'',category:'الشاورما'})}>إلغاء التعديل</button>}</div>
   {!menu.length&&<p className="q-empty">لا أصناف — أضف أول صنف من النموذج أعلاه</p>}
   {menuCategories.map(cat=><div key={cat}><h3>{cat}</h3><div className="o-grid">{menu.filter(x=>x.category===cat).map(x=><article key={x.id} className="o-code">
    {itemForm.id===x.id?<>
     <label>اسم الصنف<input autoFocus value={itemForm.name} onChange={e=>setItemForm({...itemForm,name:e.target.value})}/></label>
     <label>السعر (ريال)<input value={itemForm.price} onChange={e=>setItemForm({...itemForm,price:e.target.value})}/></label>
     <label>القسم<input value={itemForm.category} onChange={e=>setItemForm({...itemForm,category:e.target.value})} list="o-categories"/></label>
     <div className="q-actions">
      <button type="button" className="o-use" onClick={saveItem}>حفظ التعديل</button>
      <button type="button" onClick={()=>setItemForm({id:'',name:'',price:'',category:'الشاورما'})}>إلغاء</button>
     </div>
    </>:<>
    <strong>{x.name}</strong><span>{x.price} ريال</span>{form.itemId===x.id&&<small>مختار ✓</small>}
    <div className="q-actions">
     <button type="button" onClick={()=>{setForm(f=>({...f,itemId:x.id}));setMsg(`اختير: ${x.name} — ${x.price} ريال`);window.scrollTo({top:0,behavior:'smooth'})}}>اختيار للكود</button>
     <button type="button" onClick={()=>setItemForm({id:x.id,name:x.name,price:x.price,category:x.category})}>تعديل</button>
     <button type="button" onClick={()=>deleteItem(x)}>حذف</button>
    </div></>}</article>)}</div></div>)}
  </section>

  <section className="q-section"><div className="q-head"><h2>تتبع المعلنين والحملات</h2></div>
   {!advertisers.length?<p className="q-empty">لا عروض بعد</p>:<div className="d-table-wrap"><table className="d-table"><thead><tr><th>المعلن / الحملة</th><th>أكواد</th><th>عملاء استخدموا</th><th>نسبة الاستخدام</th><th>الوسيطاء</th><th>بيروت</th></tr></thead><tbody>
   {advertisers.map(([k,v])=><tr key={k}><td>{k}</td><td>{v.total}</td><td>{v.used}</td><td>{v.total?Math.round(v.used/v.total*100):0}%</td><td>{v.wasita}</td><td>{v.beirut}</td></tr>)}
   </tbody></table></div>}
  </section>

  <section className="q-section"><div className="q-head"><h2>العروض</h2><button type="button" onClick={()=>window.print()}>طباعة الأكواد المعروضة</button></div>
   <div className="q-list">{store.offers.map(o=>{const s=stats(o.id);return <article className="q-card" key={o.id}>
    <strong>{benefitLabel(o)}</strong><span className="q-badge">{o.active?'فعال':'موقوف'}</span>
    <p>{o.description}{o.itemName?` · الصنف ${o.itemName} (${o.itemPrice} ريال)`:''} · المعلن: {o.advertiser||'—'} · الحملة: {o.campaign||'—'} · {branchLabel(o.branch)}{o.expires?` · ينتهي ${o.expires}`:''}</p>
    <p>الأكواد {s.total} · مستخدم {s.used} · متبقي {s.left}</p>
    <div className="q-actions"><button type="button" onClick={()=>setSelected(selected===o.id?'':o.id)}>{selected===o.id?'عرض الكل':'عرض أكواده'}</button>
    <button type="button" onClick={()=>addCodes(o)}>أكواد إضافية</button>
    <button type="button" onClick={()=>update({...store,offers:store.offers.map(x=>x.id===o.id?{...x,active:!x.active}:x)})}>{o.active?'إيقاف':'تفعيل'}</button>
    {isOwner&&<button type="button" onClick={()=>deleteOffer(o)}>حذف العرض</button>}</div>
   </article>})}</div>
  </section>

  <section className="q-section o-print"><div className="q-head"><h2>الأكواد ({filteredCodes.length})</h2>
   {isOwner&&filteredCodes.length>0&&<button type="button" onClick={deleteAllCodes}>{selected?`حذف كل أكواد هذا العرض (${filteredCodes.length})`:`حذف كل الأكواد (${filteredCodes.length})`}</button>}</div>
   {!filteredCodes.length&&<p className="q-empty">لا أكواد</p>}
   <div className="o-grid">{shownCodes.map(c=>{const o=offerById.get(c.offerId);return <article className={`o-code ${c.usedAt?'used':''}`} key={c.id}>
    <QrImg code={c.code}/><strong dir="ltr">{c.code}</strong><span>عرض خاص — شاورما بسيط</span><small>قدّم الكود للكاشير للاستفادة من العرض</small><small>{o?branchLabel(o.branch):''}{o?.expires?` · ينتهي ${o.expires}`:''}</small>
    <small>{c.usedAt?`مستخدم ${fmtDate(c.usedAt)} · ${branchLabel(c.usedBranch||'all')}`:'متاح'}</small>
    <div className="q-actions">
     <button type="button" disabled={exporting===c.id} onClick={()=>exportCodeImage(c,false)}>{exporting===c.id?'جارٍ الإنشاء…':'تنزيل صورة PNG'}</button>
     <button type="button" disabled={exporting===c.id} onClick={()=>exportCodeImage(c,true)}>مشاركة الصورة</button>
     <button type="button" onClick={()=>{navigator.clipboard?.writeText(c.code);setMsg('نُسخ الكود')}}>نسخ</button>
     {isOwner&&<button type="button" onClick={()=>deleteCode(c)}>حذف الكود</button>}
    </div>
   </article>})}</div>
   {filteredCodes.length>shownCodes.length&&<p>تُعرض أول 200 من {filteredCodes.length} — صدّر CSV للكل.</p>}
  </section>

  <section className="q-section"><div className="q-head"><h2>سجل الاستخدام</h2></div>
   {!usedCodes.length?<p className="q-empty">لا استخدام بعد</p>:usedCodes.slice(0,100).map(c=>{const o=offerById.get(c.offerId);return <p key={c.id}>{fmtDate(c.usedAt)} · {branchLabel(c.usedBranch||'all')} · {o?benefitLabel(o):''} · المعلن {o?.advertiser||'—'} / {o?.campaign||'—'} · <span dir="ltr">{c.code}</span></p>})}
  </section>
 </div>
}
