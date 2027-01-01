import {OFFERS_STORE_KEY} from '../accessLogic'
import {notifyLocalChange} from '../notifyChange'
import {emptyStore,type OffersStore} from './types'
import {MENU} from './menu'
export function loadStore():OffersStore{try{const raw=localStorage.getItem(OFFERS_STORE_KEY);if(!raw)return {...emptyStore(),menu:MENU};const p=JSON.parse(raw) as Partial<OffersStore>;return{version:1,offers:Array.isArray(p.offers)?p.offers:[],codes:Array.isArray(p.codes)?p.codes:[],menu:Array.isArray(p.menu)?p.menu:MENU,codesDeletedAt:typeof p.codesDeletedAt==='string'?p.codesDeletedAt:undefined}}catch{return {...emptyStore(),menu:MENU}}}
export function saveStore(s:OffersStore){try{localStorage.setItem(OFFERS_STORE_KEY,JSON.stringify(s))}catch{}notifyLocalChange()}
