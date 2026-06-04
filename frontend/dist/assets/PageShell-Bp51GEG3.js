import{a as m,r as l,j as e,N as b}from"./index-NJQbpetC.js";import{c as n}from"./createLucideIcon-B5i2VBbk.js";import{K as x}from"./key-round-BbGcCDVs.js";/**
 * @license lucide-react v1.17.0 - ISC
 *
 * This source code is licensed under the ISC license.
 * See the LICENSE file in the root directory of this source tree.
 */const p=[["path",{d:"M15 21v-8a1 1 0 0 0-1-1h-4a1 1 0 0 0-1 1v8",key:"5wwlr5"}],["path",{d:"M3 10a2 2 0 0 1 .709-1.528l7-6a2 2 0 0 1 2.582 0l7 6A2 2 0 0 1 21 10v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z",key:"r6nss1"}]],v=n("house",p);/**
 * @license lucide-react v1.17.0 - ISC
 *
 * This source code is licensed under the ISC license.
 * See the LICENSE file in the root directory of this source tree.
 */const j=[["rect",{width:"7",height:"7",x:"3",y:"3",rx:"1",key:"1g98yp"}],["rect",{width:"7",height:"7",x:"14",y:"3",rx:"1",key:"6d4xhi"}],["rect",{width:"7",height:"7",x:"14",y:"14",rx:"1",key:"nxv5o0"}],["rect",{width:"7",height:"7",x:"3",y:"14",rx:"1",key:"1bb6yr"}]],N=n("layout-grid",j);/**
 * @license lucide-react v1.17.0 - ISC
 *
 * This source code is licensed under the ISC license.
 * See the LICENSE file in the root directory of this source tree.
 */const y=[["path",{d:"m16 17 5-5-5-5",key:"1bji2h"}],["path",{d:"M21 12H9",key:"dn1m92"}],["path",{d:"M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4",key:"1uf3rs"}]],k=n("log-out",y);/**
 * @license lucide-react v1.17.0 - ISC
 *
 * This source code is licensed under the ISC license.
 * See the LICENSE file in the root directory of this source tree.
 */const g=[["path",{d:"M4 5h16",key:"1tepv9"}],["path",{d:"M4 12h16",key:"1lakjw"}],["path",{d:"M4 19h16",key:"1djgab"}]],r=n("menu",g);/**
 * @license lucide-react v1.17.0 - ISC
 *
 * This source code is licensed under the ISC license.
 * See the LICENSE file in the root directory of this source tree.
 */const M=[["path",{d:"M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8",key:"v9h5vc"}],["path",{d:"M21 3v5h-5",key:"1q7to0"}],["path",{d:"M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16",key:"3uifl3"}],["path",{d:"M8 16H3v5",key:"1cv678"}]],f=n("refresh-cw",M);/**
 * @license lucide-react v1.17.0 - ISC
 *
 * This source code is licensed under the ISC license.
 * See the LICENSE file in the root directory of this source tree.
 */const w=[["path",{d:"M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2",key:"1yyitq"}],["path",{d:"M16 3.128a4 4 0 0 1 0 7.744",key:"16gr8j"}],["path",{d:"M22 21v-2a4 4 0 0 0-3-3.87",key:"kshegd"}],["circle",{cx:"9",cy:"7",r:"4",key:"nufk8"}]],_=n("users",w);/**
 * @license lucide-react v1.17.0 - ISC
 *
 * This source code is licensed under the ISC license.
 * See the LICENSE file in the root directory of this source tree.
 */const L=[["path",{d:"M18 6 6 18",key:"1bl5f8"}],["path",{d:"m6 6 12 12",key:"d8bk6v"}]],z=n("x",L);/**
 * @license lucide-react v1.17.0 - ISC
 *
 * This source code is licensed under the ISC license.
 * See the LICENSE file in the root directory of this source tree.
 */const C=[["path",{d:"M4 14a1 1 0 0 1-.78-1.63l9.9-10.2a.5.5 0 0 1 .86.46l-1.92 6.02A1 1 0 0 0 13 10h7a1 1 0 0 1 .78 1.63l-9.9 10.2a.5.5 0 0 1-.86-.46l1.92-6.02A1 1 0 0 0 11 14z",key:"1xq2db"}]],S=n("zap",C),H=[{to:"/dashboard",label:"Dashboard",icon:"grid"},{to:"/menu",label:"Menu",icon:"menu"},{to:"/home",label:"Home",icon:"home"},{to:"/quick-access",label:"Quick Actions",icon:"bolt"},{to:"/members",label:"Membership",icon:"users"}];function $({type:s}){return s==="grid"?e.jsx(N,{className:"nav-icon-svg"}):s==="menu"?e.jsx(r,{className:"nav-icon-svg"}):s==="home"?e.jsx(v,{className:"nav-icon-svg"}):s==="bolt"?e.jsx(S,{className:"nav-icon-svg"}):e.jsx(_,{className:"nav-icon-svg"})}function E(){try{const s=localStorage.getItem("selectedTrust");if(!s)return"Main Menu";const c=JSON.parse(s);return(c==null?void 0:c.name)||"Main Menu"}catch{return"Main Menu"}}function U({title:s,headerContent:c,children:d}){const o=m(),h=E(),[i,t]=l.useState(!1);return l.useEffect(()=>{const a=()=>{window.innerWidth>900&&t(!1)};return window.addEventListener("resize",a),()=>window.removeEventListener("resize",a)},[]),e.jsxs("div",{className:"page-shell",children:[e.jsxs("aside",{className:i?"sidebar mobile-open":"sidebar",children:[e.jsxs("div",{className:"brand-block",children:[e.jsx("div",{className:"brand-icon",children:"UP"}),e.jsxs("div",{children:[e.jsx("h2",{children:"User Panel"}),e.jsx("p",{children:h})]})]}),e.jsx("p",{className:"menu-label",children:"MAIN MENU"}),e.jsx("nav",{className:"sidebar-nav",children:H.map(a=>e.jsxs(b,{to:a.to,onClick:()=>t(!1),className:({isActive:u})=>u?"sidebar-link active":"sidebar-link",children:[e.jsx("span",{className:"nav-icon",children:e.jsx($,{type:a.icon})}),e.jsx("span",{children:a.label})]},a.to))}),e.jsxs("div",{className:"sidebar-actions",children:[e.jsxs("button",{type:"button",className:"action-btn trust-btn",onClick:()=>{t(!1),o("/auth/select-trust")},children:[e.jsx(f,{className:"action-icon-svg"}),e.jsx("span",{children:"Switch Trust"})]}),e.jsxs("button",{type:"button",className:"action-btn password-btn",onClick:()=>{t(!1),o("/change-password")},children:[e.jsx(x,{className:"action-icon-svg"}),e.jsx("span",{children:"Change Password"})]}),e.jsxs("button",{type:"button",className:"action-btn logout-btn",onClick:()=>{t(!1),o("/auth/login")},children:[e.jsx(k,{className:"action-icon-svg"}),e.jsx("span",{children:"Logout"})]})]})]}),e.jsxs("section",{className:"content-area",children:[e.jsxs("header",{className:"page-shell-header",children:[e.jsx("button",{type:"button",className:"mobile-menu-btn",onClick:()=>t(a=>!a),children:i?e.jsx(z,{size:18}):e.jsx(r,{size:18})}),c||e.jsx("h1",{children:s})]}),e.jsx("main",{className:"page-shell-main",children:d})]}),i?e.jsx("button",{type:"button",className:"sidebar-overlay","aria-label":"Close sidebar",onClick:()=>t(!1)}):null]})}export{U as P,_ as U,z as X};
