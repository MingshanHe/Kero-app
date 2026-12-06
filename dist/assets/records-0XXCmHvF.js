import{c as n}from"./errors-2Jl7DHqF.js";/**
 * @license lucide-react v0.460.0 - ISC
 *
 * This source code is licensed under the ISC license.
 * See the LICENSE file in the root directory of this source tree.
 */const l=n("BookOpen",[["path",{d:"M12 7v14",key:"1akyts"}],["path",{d:"M3 18a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h5a4 4 0 0 1 4 4 4 4 0 0 1 4-4h5a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1h-6a3 3 0 0 0-3 3 3 3 0 0 0-3-3z",key:"ruj8y"}]]);/**
 * @license lucide-react v0.460.0 - ISC
 *
 * This source code is licensed under the ISC license.
 * See the LICENSE file in the root directory of this source tree.
 */const g=n("CalendarDays",[["path",{d:"M8 2v4",key:"1cmpym"}],["path",{d:"M16 2v4",key:"4m81vk"}],["rect",{width:"18",height:"18",x:"3",y:"4",rx:"2",key:"1hopcy"}],["path",{d:"M3 10h18",key:"8toen8"}],["path",{d:"M8 14h.01",key:"6423bh"}],["path",{d:"M12 14h.01",key:"1etili"}],["path",{d:"M16 14h.01",key:"1gbofw"}],["path",{d:"M8 18h.01",key:"lrp35t"}],["path",{d:"M12 18h.01",key:"mhygvu"}],["path",{d:"M16 18h.01",key:"kzsmim"}]]);/**
 * @license lucide-react v0.460.0 - ISC
 *
 * This source code is licensed under the ISC license.
 * See the LICENSE file in the root directory of this source tree.
 */const f=n("Check",[["path",{d:"M20 6 9 17l-5-5",key:"1gmf2c"}]]);/**
 * @license lucide-react v0.460.0 - ISC
 *
 * This source code is licensed under the ISC license.
 * See the LICENSE file in the root directory of this source tree.
 */const k=n("Plus",[["path",{d:"M5 12h14",key:"1ays0h"}],["path",{d:"M12 5v14",key:"s699le"}]]);/**
 * @license lucide-react v0.460.0 - ISC
 *
 * This source code is licensed under the ISC license.
 * See the LICENSE file in the root directory of this source tree.
 */const A=n("RefreshCw",[["path",{d:"M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8",key:"v9h5vc"}],["path",{d:"M21 3v5h-5",key:"1q7to0"}],["path",{d:"M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16",key:"3uifl3"}],["path",{d:"M8 16H3v5",key:"1cv678"}]]),M="submissions",b=e=>`projects/${e}/cards`;function S(e){return`${e}-${Date.now().toString(36)}${Math.random().toString(36).slice(2,6)}`}const w=()=>{const e=new Date;return`${e.getFullYear()}-${String(e.getMonth()+1).padStart(2,"0")}-${String(e.getDate()).padStart(2,"0")}`},a=e=>typeof e=="string"?e:e==null?"":String(e),p=(e,t)=>typeof e=="number"&&isFinite(e)?e:t,o=e=>Array.isArray(e)?e.filter(t=>typeof t=="string"):[];function i(e){return Object.fromEntries(Object.entries(e).filter(([,t])=>t!==void 0))}function v(e){const t=e.meta;return{id:e.id,title:a(t.title),column:a(t.column)||"todo",order:p(t.order,0),start:a(t.start)||void 0,due:a(t.due),doneAt:a(t.doneAt)||void 0,labels:o(t.labels),papers:o(t.papers),createdAt:a(t.createdAt),updatedAt:a(t.updatedAt),source:t.source&&typeof t.source=="object"?t.source:void 0,body:e.body}}function D(e){const{id:t,body:s,...r}=e;return{id:t,body:s,meta:i({...r,updatedAt:new Date().toISOString()})}}const h=["drafting","submitted","under_review","major_revision","minor_revision","accepted","rejected","withdrawn"],y=()=>`h${Date.now().toString(36)}${Math.random().toString(36).slice(2,6)}`;function I(e){const t=e.meta,s=h.includes(t.status)?t.status:"drafting";return{id:e.id,title:a(t.title),venue:a(t.venue),status:s,manuscriptId:a(t.manuscriptId),submittedAt:a(t.submittedAt),deadline:a(t.deadline),decisionAt:a(t.decisionAt),papers:o(t.papers),projectId:a(t.projectId),manuscript:a(t.manuscript)||void 0,coauthors:o(t.coauthors),history:(Array.isArray(t.history)?t.history:[]).map(r=>r&&r.id?r:{...r,id:y()}),reviews:Array.isArray(t.reviews)?t.reviews:[],createdAt:a(t.createdAt),updatedAt:a(t.updatedAt),body:e.body}}function $(e){const{id:t,body:s,...r}=e;return{id:t,body:s,meta:i({...r,updatedAt:new Date().toISOString()})}}function j(e){if(!/^\d{4}-\d{2}-\d{2}$/.test(e))return null;const[t,s,r]=e.split("-").map(Number),c=new Date(t,s-1,r).getTime(),d=new Date,u=new Date(d.getFullYear(),d.getMonth(),d.getDate()).getTime();return Math.round((c-u)/864e5)}export{l as B,f as C,k as P,A as R,M as S,I as a,h as b,S as c,j as d,b as e,$ as f,v as g,D as h,g as i,y as n,w as t};
