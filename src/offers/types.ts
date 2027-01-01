export type BranchId='wasita'|'beirut'
export type OfferBranch=BranchId|'all'
export const branchLabel=(b:OfferBranch)=>b==='all'?'الكل (أي فرع)':b==='wasita'?'الوسيطاء':'بيروت (الخزامى)'
export type BenefitType='free'|'discount'|'general'
export type Offer={id:string;title:string;description:string;advertiser:string;campaign:string;branch:OfferBranch;expires:string;active:boolean;createdAt:string;itemId?:string;itemName?:string;itemPrice?:string;benefitType?:BenefitType;discountValue?:number;discountUnit?:'percent'|'sar'}
export type OfferCode={id:string;offerId:string;code:string;usedAt:string;usedBranch:BranchId|''}
export type MenuItem={id:string;name:string;price:string;category:string}
export type OffersStore={version:1;offers:Offer[];codes:OfferCode[];menu?:MenuItem[];codesDeletedAt?:string}
export const emptyStore=():OffersStore=>({version:1,offers:[],codes:[]})
export const newId=(p='off')=>`${p}-${Date.now()}-${Math.random().toString(36).slice(2,8)}`
export function makeCode(existing:Set<string>):string{
 const chars='ABCDEFGHJKLMNPQRSTUVWXYZ23456789';const buf=new Uint32Array(8);crypto.getRandomValues(buf)
 let code='';for(const n of buf)code+=chars[n%chars.length]
 const full=`BASET-${code.slice(0,4)}-${code.slice(4)}`
 return existing.has(full)?makeCode(existing):full
}
