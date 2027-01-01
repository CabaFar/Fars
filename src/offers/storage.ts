import {OFFERS_STORE_KEY} from '../accessLogic'
import {notifyLocalChange} from '../notifyChange'
import {emptyStore,type OffersStore} from './types'
export function loadStore():OffersStore{try{const raw=localStorage.getItem(OFFERS_STORE_KEY);if(!raw)return emptyStore();const p=JSON.parse(raw) as Partial<OffersStore>;return{version:1,offers:Array.isArray(p.offers)?p.offers:[],codes:Array.isArray(p.codes)?p.codes:[]}}catch{return emptyStore()}}
export function saveStore(s:OffersStore){try{localStorage.setItem(OFFERS_STORE_KEY,JSON.stringify(s))}catch{}notifyLocalChange()}
