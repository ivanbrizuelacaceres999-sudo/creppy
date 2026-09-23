import React, { useState, useEffect, useMemo } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  BarChart, Bar, XAxis, YAxis, CartesianGrid,
  Tooltip as RTooltip, ResponsiveContainer,
} from 'recharts';
import {
  TrendingUp, AlertTriangle, Award, Flame,
  ChevronLeft, ChevronRight, Zap, ShieldAlert,
  Package, X, Search, FileDown, PartyPopper, Store, ArrowRightLeft,
} from 'lucide-react';
import { api } from '../api';
import { Local, LOCAL_LABELS } from '../types';
import * as XLSX from 'xlsx';

// ─── Helpers ──────────────────────────────────────────────────
const gs  = (n: number) => 'Gs. ' + Math.round(n || 0).toLocaleString('es-PY');
const gsN = (n: number) => Math.round(n || 0).toLocaleString('es-PY');
const pct = (n: number) => `${Math.round(n || 0)}%`;

const mesKey = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}`;
const mesActual  = () => mesKey(new Date());
const anioActual = () => new Date().getFullYear();

const nombreMes = (mk: string) => {
  if (!mk) return '';
  const [y, m] = mk.split('-');
  return new Date(+y,+m-1,1).toLocaleDateString('es-PY',{month:'long',year:'numeric'});
};
const nombreMesCorto = (mk: string) => {
  if (!mk) return '';
  const [y, m] = mk.split('-');
  return new Date(+y,+m-1,1).toLocaleDateString('es-PY',{month:'short'});
};

const diaKey = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;

// Semana ISO 8601 (lunes a domingo) — mismo criterio que usan calendarios y planillas.
const semanaKey = (d: Date) => {
  const date = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));
  const diaISO = (date.getUTCDay() + 6) % 7; // lunes=0 ... domingo=6
  date.setUTCDate(date.getUTCDate() - diaISO + 3); // jueves de esta semana
  const primerJueves = new Date(Date.UTC(date.getUTCFullYear(), 0, 4));
  const nroSemana = 1 + Math.round(
    ((date.getTime() - primerJueves.getTime()) / 86400000 - 3 + ((primerJueves.getUTCDay() + 6) % 7)) / 7
  );
  return `${date.getUTCFullYear()}-S${String(nroSemana).padStart(2, '0')}`;
};

// Solo desde dic 2025
const FECHA_MIN = new Date(2025, 11, 1);

// Horario real del local: martes a domingo, 17:00 a 01:00 (lunes cerrado)
const HORAS_LOCAL = [17, 18, 19, 20, 21, 22, 23, 0];
const DIAS_LOCAL  = [
  { dow: 2, label: 'Mar' },
  { dow: 3, label: 'Mié' },
  { dow: 4, label: 'Jue' },
  { dow: 5, label: 'Vie' },
  { dow: 6, label: 'Sáb' },
  { dow: 0, label: 'Dom' },
];
const esFechaValida = (str: string) => {
  if (!str) return false;
  const m1 = str.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  if (m1) { const d = new Date(+m1[3],+m1[2]-1,+m1[1]); return d >= FECHA_MIN && d <= new Date(); }
  const d2 = new Date(str);
  return !isNaN(d2.getTime()) && d2 >= FECHA_MIN;
};

// ── Helpers del sistema viejo ──────────────────────────────────
function getFecha(c:any):Date|null{
  const raw=c?.fecha||c?.createdAt;
  if(!raw)return null;
  // formato DD/MM/YYYY
  const m1=String(raw).match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  if(m1){const d=new Date(+m1[3],+m1[2]-1,+m1[1]);return isNaN(d.getTime())?null:d;}
  // ISO u otro formato reconocible por Date
  const d=new Date(raw);
  return isNaN(d.getTime())?null:d;
}
function getYear(c:any){const f=getFecha(c);return f?f.getFullYear():null;}
function getMonthKey(c:any):string|null{const f=getFecha(c);if(!f)return null;return `${f.getFullYear()}-${String(f.getMonth()+1).padStart(2,'0')}`;}
function getDayKey(c:any):string|null{const f=getFecha(c);if(!f)return null;return `${f.getFullYear()}-${String(f.getMonth()+1).padStart(2,'0')}-${String(f.getDate()).padStart(2,'0')}`;}
function esDelivery(mesa:any):boolean{if(!mesa)return false;if(mesa.tipo==='delivery')return true;if(mesa.tipo==='mesa')return false;const raw=mesa.numeroMesa??mesa.numero;return raw==null?false:!/\d/.test(String(raw));}
function norm(txt:string){return String(txt||'').toLowerCase().trim().replace(/\s+/g,' ');}

function armarMapaProductos(prods:any[]):Record<string,any>{
  const mapa:Record<string,any>={};
  const numV=(v:any)=>{if(v==null)return 0;if(typeof v==='number')return isFinite(v)?v:0;const n=Number(String(v).replace(/\./g,'').replace(',','.').replace(/[^\d.-]/g,''));return isFinite(n)?n:0;};
  (prods||[]).forEach(p=>{if(!p?.nombre)return;const key=norm(p.nombre);const cat=typeof p.categoria==='string'&&p.categoria.trim()?p.categoria.trim():null;if(!cat||mapa[key])return;mapa[key]={id:p._id,nombre:p.nombre,precioVenta:numV(p.precioVenta||0),costo:numV(p.costoTotalProduccion||p.costoInsumos||p.costo||0),categoria:cat};});
  return mapa;
}

function calcularStats(cierres:any[],mapa:Record<string,any>){
  const numGs=(v:any)=>{if(v==null)return 0;if(typeof v==='number')return isFinite(v)?v:0;const n=Number(String(v).replace(/\./g,'').replace(/[^\d.-]/g,''));return isFinite(n)?n:0;};
  const acc:any={totalGs:0,unidades:0,mesas:0,deliveryMesas:0,reservaMesas:0,gananciaRealTotal:0,gananciaRealDelivery:0,gananciaRealLocal:0,gananciaRealReservas:0,facturacionDelivery:0,facturacionLocal:0,facturacionReservas:0,categoriasGlobal:{},categoriasDelivery:{},categoriasLocal:{},prodCountGlobal:{},prodCountLocal:{},prodCountDelivery:{},facturacionPorMes:{},productos:{},porDia:{}};
  const fechasValidas:Date[]=[];
  cierres.forEach(cierre=>{
    const fechaObj=getFecha(cierre);if(!fechaObj)return;fechasValidas.push(fechaObj);
    const mk=`${fechaObj.getFullYear()}-${String(fechaObj.getMonth()+1).padStart(2,'0')}`;
    const dk=getDayKey(cierre);
    const totalCierre=Math.round(numGs(cierre.totalGeneral||0));acc.totalGs+=totalCierre;acc.facturacionPorMes[mk]=(acc.facturacionPorMes[mk]||0)+totalCierre;
    (cierre.mesas||[]).forEach((mesa:any)=>{
      const esDel=mesa?.tipo==='delivery'||esDelivery(mesa);const esRes=mesa?.tipo==='reserva';
      const totalMesa=Math.round(numGs(mesa?.total||mesa?.totalGeneral||0));
      acc.mesas++;if(esDel)acc.deliveryMesas++;if(esRes)acc.reservaMesas++;
      if(esDel)acc.facturacionDelivery+=totalMesa;else if(esRes)acc.facturacionReservas+=totalMesa;else acc.facturacionLocal+=totalMesa;
      if(dk){if(!acc.porDia[dk])acc.porDia[dk]={totalGs:0,deliveryTotalGs:0,totalMesas:0,gananciaTotal:0,gananciaDelivery:0,gananciaLocal:0,deliveryMesas:0,productos:{}};acc.porDia[dk].totalGs+=totalMesa;acc.porDia[dk].totalMesas+=1;if(esDel){acc.porDia[dk].deliveryTotalGs+=totalMesa;acc.porDia[dk].deliveryMesas+=1;}}
      (mesa.items||[]).forEach((item:any)=>{
        const nombreRaw=item?.consumicion;if(!nombreRaw)return;const q=Number(item.cantidad)||0;if(q<=0)return;
        const prod=mapa[norm(nombreRaw)];if(!prod?.categoria)return;
        const precioUnit=Math.round(numGs(prod.precioVenta||item?.precioUnit||0));const costoUnit=Math.round(numGs(prod.costo||0));
        const totalItem=precioUnit*q;const costoTotal=costoUnit*q;const ganancia=totalItem-costoTotal;
        acc.unidades+=q;acc.gananciaRealTotal+=ganancia;if(esDel)acc.gananciaRealDelivery+=ganancia;else if(esRes)acc.gananciaRealReservas+=ganancia;else acc.gananciaRealLocal+=ganancia;
        if(dk){acc.porDia[dk].gananciaTotal+=ganancia;if(esDel)acc.porDia[dk].gananciaDelivery+=ganancia;else acc.porDia[dk].gananciaLocal+=ganancia;acc.porDia[dk].productos[nombreRaw]=(acc.porDia[dk].productos[nombreRaw]||0)+q;}
        const cat=prod.categoria;const sumarCat=(t:any)=>{if(!t[cat])t[cat]={};t[cat][prod.nombre]=(t[cat][prod.nombre]||0)+q;};
        sumarCat(acc.categoriasGlobal);if(esDel)sumarCat(acc.categoriasDelivery);else if(!esRes)sumarCat(acc.categoriasLocal);
        acc.prodCountGlobal[prod.nombre]=(acc.prodCountGlobal[prod.nombre]||0)+q;if(esDel)acc.prodCountDelivery[prod.nombre]=(acc.prodCountDelivery[prod.nombre]||0)+q;else acc.prodCountLocal[prod.nombre]=(acc.prodCountLocal[prod.nombre]||0)+q;
        if(!acc.productos[prod.nombre])acc.productos[prod.nombre]={nombre:prod.nombre,cantidad:0,total:0,costoTotal:0};
        acc.productos[prod.nombre].cantidad+=q;acc.productos[prod.nombre].total+=totalItem;acc.productos[prod.nombre].costoTotal+=costoTotal;
      });
    });
  });
  const diasConVentas=Math.max(1,Object.keys(acc.porDia).length);let diasPeriodo=1;
  if(fechasValidas.length>1){fechasValidas.sort((a,b)=>a.getTime()-b.getTime());diasPeriodo=Math.max(1,Math.floor((fechasValidas[fechasValidas.length-1].getTime()-fechasValidas[0].getTime())/86400000)+1);}
  const sem=diasPeriodo/7;const mes=diasPeriodo/30.44;
  const listaProductosGlobal=Object.values(acc.productos).map((p:any)=>({nombre:p.nombre,cantidad:p.cantidad,total:Math.round(p.total),costoTotal:Math.round(p.costoTotal),ganancia:Math.round(p.total-p.costoTotal),precioUnit:p.cantidad>0?Math.round(p.total/p.cantidad):0,costoUnit:p.cantidad>0?Math.round(p.costoTotal/p.cantidad):0,promedioDiario:p.cantidad/diasPeriodo,promedioSemanal:p.cantidad/sem,promedioMensual:p.cantidad/mes})).sort((a:any,b:any)=>b.cantidad-a.cantidad);
  const maxDe=(obj:any)=>Object.entries(obj).reduce((best:any,[n,c])=>(c as number)>best.cantidad?{nombre:n,cantidad:c}:best,{nombre:null,cantidad:0});
  const calcTopCats=(cats:any)=>{const r:any={};Object.entries(cats).forEach(([cat,prods]:any)=>{let top={nombre:null as string|null,cantidad:0};Object.entries(prods).forEach(([n,c]:any)=>{if(c>top.cantidad)top={nombre:n,cantidad:c};});r[cat]=top;});return r;};
  let diaMasGanancia={dia:null as string|null,ganancia:0};Object.entries(acc.porDia).forEach(([dia,d]:any)=>{const g=Math.round(d.gananciaTotal||0);if(g>diaMasGanancia.ganancia)diaMasGanancia={dia,ganancia:g};});
  return {totalGs:Math.round(acc.totalGs),unidades:acc.unidades,mesas:acc.mesas,deliveryMesas:acc.deliveryMesas,reservaMesas:acc.reservaMesas,gananciaRealTotal:Math.round(acc.gananciaRealTotal),gananciaRealDelivery:Math.round(acc.gananciaRealDelivery),gananciaRealLocal:Math.round(acc.gananciaRealLocal),gananciaRealReservas:Math.round(acc.gananciaRealReservas),facturacionDelivery:Math.round(acc.facturacionDelivery),facturacionLocal:Math.round(acc.facturacionLocal),facturacionReservas:Math.round(acc.facturacionReservas),masVendidoGlobal:maxDe(acc.prodCountGlobal),masVendidoLocal:maxDe(acc.prodCountLocal),masVendidoDelivery:maxDe(acc.prodCountDelivery),mesMasVentas:maxDe(acc.facturacionPorMes),topCategoriasGlobal:calcTopCats(acc.categoriasGlobal),topCategoriasDelivery:calcTopCats(acc.categoriasDelivery),topCategoriasLocal:calcTopCats(acc.categoriasLocal),listaProductosGlobal,porDia:acc.porDia,facturacionPorMes:acc.facturacionPorMes,diaMasGanancia,promedioGananciaDiaria:Math.round(acc.gananciaRealTotal/diasConVentas),promedioGananciaSemanal:Math.round((acc.gananciaRealTotal/diasConVentas)*7)};
}
function obtenerMesesDisponibles(cierres:any[]){const s=new Set<string>();cierres.forEach(c=>{const mk=getMonthKey(c);if(mk&&mk>='2025-12')s.add(mk);});return Array.from(s).sort();}
function filtrarPorMes(cierres:any[],mk:string){return cierres.filter(c=>getMonthKey(c)===mk);}

// ── Sub-componente tabla con scroll ───────────────────────────
function TablaOld({lista,busqueda,setBusqueda,titulo,onExport}:{lista:any[];busqueda:string;setBusqueda:(v:string)=>void;titulo:string;onExport:()=>void}){
  const [filtro, setFiltro] = useState('');
  useEffect(()=>{const t=setTimeout(()=>setFiltro(busqueda),200);return()=>clearTimeout(t);},[busqueda]);
  const filtrada = useMemo(()=>lista.filter(p=>norm(p.nombre).includes(norm(filtro))),[lista,filtro]);
  const gsL=(n:number)=>Math.round(n||0).toLocaleString('es-PY');
  return(
    <div className="bg-white rounded-2xl border border-gray-100 shadow-sm overflow-hidden">
      <div className="px-5 py-4 border-b border-gray-100 flex flex-wrap items-center justify-between gap-3">
        <p className="font-black text-gray-900">{titulo}</p>
        <div className="flex items-center gap-2">
          <div className="relative">
            <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400"/>
            <input type="text" placeholder="Buscar..." value={busqueda} onChange={e=>setBusqueda(e.target.value)}
              className="pl-8 pr-7 py-2 border border-gray-200 rounded-xl text-sm focus:border-lila outline-none w-44"/>
            {busqueda&&<button onClick={()=>setBusqueda('')} className="absolute right-2.5 top-1/2 -translate-y-1/2 text-gray-400"><X size={13}/></button>}
          </div>
          <button onClick={onExport} className="flex items-center gap-1.5 px-3 py-2 bg-green-500 text-white rounded-xl font-black text-xs hover:bg-green-600 active:scale-95 transition-all"><FileDown size={14}/> Excel</button>
        </div>
      </div>
      <div className="overflow-x-auto"><div className="max-h-[380px] overflow-y-auto">
        <table className="w-full text-sm">
          <thead className="sticky top-0 z-10 bg-gray-50 border-b border-gray-100 shadow-sm">
            <tr>{['#','Producto','Cant.','Precio Unit.','Costo Unit.','Costo Total','Total Vendido','Ganancia Real','Prom.Diario','Prom.Sem.','Prom.Mes'].map(h=><th key={h} className="px-3 py-2.5 text-left text-[10px] font-black text-gray-400 uppercase tracking-widest whitespace-nowrap">{h}</th>)}</tr>
          </thead>
          <tbody className="divide-y divide-gray-50">
            {filtrada.length===0?<tr><td colSpan={11} className="px-4 py-10 text-center text-gray-300 italic text-sm">{busqueda?'Sin resultados':'Sin datos'}</td></tr>
            :filtrada.map((p:any,i:number)=>(
              <tr key={p.nombre} className="hover:bg-lila-suave/20">
                <td className="px-3 py-2.5 text-[11px] font-black text-gray-400">{i+1}</td>
                <td className="px-3 py-2.5 font-bold text-gray-900 max-w-[160px] truncate">{p.nombre}</td>
                <td className="px-3 py-2.5 font-black text-gray-900">{p.cantidad}</td>
                <td className="px-3 py-2.5 text-gray-600 text-xs">Gs {gsL(p.precioUnit)}</td>
                <td className="px-3 py-2.5 text-gray-600 text-xs">Gs {gsL(p.costoUnit)}</td>
                <td className="px-3 py-2.5 text-gray-600 text-xs">Gs {gsL(p.costoTotal)}</td>
                <td className="px-3 py-2.5 font-bold text-gray-900 text-xs">Gs {gsL(p.total)}</td>
                <td className={`px-3 py-2.5 font-black text-xs ${p.ganancia>=0?'text-green-600':'text-red-500'}`}>Gs {gsL(p.ganancia)}</td>
                <td className="px-3 py-2.5 text-gray-400 text-xs">{p.promedioDiario?.toFixed(2)||'0.00'}</td>
                <td className="px-3 py-2.5 text-gray-400 text-xs">{p.promedioSemanal?.toFixed(2)||'0.00'}</td>
                <td className="px-3 py-2.5 text-gray-400 text-xs">{p.promedioMensual?.toFixed(2)||'0.00'}</td>
              </tr>
            ))}
          </tbody>
          {filtrada.length>0&&<tfoot className="sticky bottom-0 bg-lila-suave border-t-2 border-lila/20"><tr>
            <td colSpan={2} className="px-3 py-2 font-black text-lila-oscuro text-xs uppercase tracking-widest">TOTAL</td>
            <td className="px-3 py-2 font-black text-lila-oscuro text-xs">{filtrada.reduce((a:number,p:any)=>a+p.cantidad,0)}</td>
            <td colSpan={3}/>
            <td className="px-3 py-2 font-black text-lila-oscuro text-xs">Gs {gsL(filtrada.reduce((a:number,p:any)=>a+p.total,0))}</td>
            <td className="px-3 py-2 font-black text-green-600 text-xs">Gs {gsL(filtrada.reduce((a:number,p:any)=>a+p.ganancia,0))}</td>
            <td colSpan={3}/>
          </tr></tfoot>}
        </table>
      </div></div>
    </div>
  );
}

// ─── Badge ─────────────────────────────────────────────────────
const BADGE: Record<string,{label:string;icon:string;bg:string;txt:string}> = {
  muy_rentable:   {label:'Muy rentable',   icon:'🔥', bg:'bg-green-100',  txt:'text-green-800' },
  rentable:       {label:'Rentable',       icon:'✅', bg:'bg-lila-suave', txt:'text-lila-oscuro'},
  revisar_margen: {label:'Revisar margen', icon:'⚠️', bg:'bg-amber-100',  txt:'text-amber-800' },
  baja_venta:     {label:'Baja venta',     icon:'📉', bg:'bg-gray-100',   txt:'text-gray-500'  },
  perdida:        {label:'Con pérdida',    icon:'🚨', bg:'bg-red-100',    txt:'text-red-700'   },
  sin_costos:     {label:'Sin costos',     icon:'📁', bg:'bg-gray-100',   txt:'text-gray-400'  },
};
const TOP_COLOR: Record<string,string> = {
  muy_rentable:'bg-green-400', rentable:'bg-lila',
  revisar_margen:'bg-amber-400', perdida:'bg-red-400',
  baja_venta:'bg-gray-300', sin_costos:'bg-gray-200',
};

// ─── Tooltip ───────────────────────────────────────────────────
const ChartTip = ({active,payload,label}: any) => {
  if (!active||!payload?.length) return null;
  return (
    <div className="bg-white rounded-xl shadow-lg border border-gray-100 px-3 py-2 text-xs">
      <p className="font-black text-gray-700 mb-0.5">{label}</p>
      {payload.map((p:any,i:number)=>(
        <p key={i} style={{color:p.color}} className="font-bold">{p.name}: {p.value>999?gs(p.value):p.value}</p>
      ))}
    </div>
  );
};

// ─── MODAL ─────────────────────────────────────────────────────
function Modal({title,subtitle,onClose,children}:{title:string;subtitle?:string;onClose:()=>void;children:React.ReactNode}) {
  return (
    <motion.div initial={{opacity:0}} animate={{opacity:1}} exit={{opacity:0}}
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40 backdrop-blur-sm"
      onClick={onClose}>
      <motion.div initial={{scale:0.95,opacity:0,y:12}} animate={{scale:1,opacity:1,y:0}}
        exit={{scale:0.95,opacity:0}} onClick={e=>e.stopPropagation()}
        className="bg-white rounded-3xl shadow-2xl w-full max-w-sm overflow-hidden">
        <div className="flex items-start justify-between gap-3 px-5 pt-5 pb-4 border-b border-gray-100">
          <div>
            <p className="font-black text-gray-900">{title}</p>
            {subtitle&&<p className="text-[10px] text-gray-400 font-bold uppercase tracking-widest mt-0.5">{subtitle}</p>}
          </div>
          <button onClick={onClose} className="p-1 hover:bg-gray-100 rounded-lg transition-colors shrink-0">
            <X size={16} className="text-gray-400"/>
          </button>
        </div>
        <div className="p-5">{children}</div>
      </motion.div>
    </motion.div>
  );
}

// ─── PRODUCT CARD ──────────────────────────────────────────────
function ProductCard({p,idx,onClick}:{p:any;idx:number;onClick?:()=>void}) {
  const badge    = BADGE[p.badge??'sin_costos']??BADGE.sin_costos;
  const esHist   = p.badge==='sin_costos';
  const costoBar = p.facturacionTotal>0 ? Math.min(100,Math.round(((p.costoTotal||0)/p.facturacionTotal)*100)) : 0;
  const mc       = p.margenPct>=30?'text-green-600':p.margenPct>=15?'text-amber-500':'text-red-500';

  return (
    <motion.div initial={{opacity:0,y:12}} animate={{opacity:1,y:0}} transition={{delay:idx*0.03}}
      onClick={onClick}
      className={`bg-white rounded-2xl overflow-hidden transition-all flex-shrink-0 ${
        esHist
          ? 'border border-dashed border-gray-200 opacity-80'
          : 'border border-gray-100 shadow-sm hover:shadow-md cursor-pointer hover:-translate-y-0.5'
      }`}>
      <div className={`h-1.5 ${TOP_COLOR[p.badge??'sin_costos']??'bg-gray-200'}`}/>
      <div className="p-4 space-y-3">
        {/* Header */}
        <div className="flex items-start justify-between gap-2">
          <div className="flex-1 min-w-0">
            <p className="font-black text-gray-900 truncate text-sm">{p.nombre}</p>
            {p.categoria&&<p className="text-[10px] font-bold text-gray-400 uppercase tracking-widest mt-0.5">{p.categoria}</p>}
          </div>
          <span className={`text-[10px] font-black px-2 py-0.5 rounded-full shrink-0 ${badge.bg} ${badge.txt}`}>
            {badge.icon} {badge.label}
          </span>
        </div>

        {/* Métricas */}
        {esHist ? (
          <div className="grid grid-cols-2 gap-2">
            <div className="bg-gray-50 rounded-xl p-2.5 text-center">
              <p className="text-[9px] font-black text-gray-400 uppercase tracking-widest">Facturación</p>
              <p className="font-black text-gray-700 text-xs mt-0.5">{gs(p.facturacionTotal||0)}</p>
            </div>
            <div className="bg-gray-50 rounded-xl p-2.5 text-center">
              <p className="text-[9px] font-black text-gray-400 uppercase tracking-widest">Uds</p>
              <p className="text-2xl font-black text-gray-900">{p.cantidad}</p>
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-3 divide-x divide-gray-100 bg-gray-50 rounded-xl overflow-hidden">
            <div className="px-2 py-2.5 text-center">
              <p className="text-[9px] font-black text-gray-400 uppercase tracking-widest">Ganancia</p>
              <p className={`text-xs font-black mt-0.5 ${p.gananciaTotal>=0?'text-green-600':'text-red-500'}`}>{gs(p.gananciaTotal)}</p>
            </div>
            <div className="px-2 py-2.5 text-center">
              <p className="text-[9px] font-black text-gray-400 uppercase tracking-widest">Margen</p>
              <p className={`text-xl font-black mt-0.5 ${mc}`}>{pct(p.margenPct)}</p>
            </div>
            <div className="px-2 py-2.5 text-center">
              <p className="text-[9px] font-black text-gray-400 uppercase tracking-widest">Uds</p>
              <p className="text-xl font-black text-gray-900 mt-0.5">{p.cantidad}</p>
            </div>
          </div>
        )}

        {/* Barra o aviso */}
        {esHist ? (
          <p className="text-[10px] text-gray-400 text-center bg-gray-50 rounded-lg py-1.5">
            Dato del sistema anterior — sin costos de producción.
          </p>
        ) : (
          <div className="space-y-1">
            <div className="h-2 rounded-full overflow-hidden flex bg-gray-100">
              <div className="h-full bg-red-300" style={{width:`${costoBar}%`}}/>
              <div className="h-full bg-green-400 flex-1"/>
            </div>
            <div className="flex justify-between text-[9px] text-gray-400 font-bold">
              <span>Costo {costoBar}%</span><span>Ganancia {100-costoBar}%</span>
            </div>
          </div>
        )}

        {p.sugerencia&&!esHist&&(
          <div className="bg-amber-50 border border-amber-100 rounded-lg px-2.5 py-2 flex gap-1.5">
            <AlertTriangle size={11} className="text-amber-500 shrink-0 mt-0.5"/>
            <p className="text-[10px] text-amber-700 font-medium leading-relaxed">{p.sugerencia}</p>
          </div>
        )}
      </div>
    </motion.div>
  );
}

// ─── COMPONENTE PRINCIPAL ──────────────────────────────────────
type Gran = 'semana'|'mes'|'anio';
type ModalT = 'producto'|'ganadores'|'enriesgo'|'inflacion'|'supervivencia'|'horapico'|'mejormes'|null;

export default function Estadisticas({ local = 'creppy' }: { local?: Local }) {
  const [gran, setGran]               = useState<Gran>('mes');
  const [cruces, setCruces]           = useState<any[]>([]);
  const [busquedaCruces, setBusquedaCruces] = useState('');
  const [periodoMes, setPeriodoMes]   = useState(mesActual());
  const [periodoSem, setPeriodoSem]   = useState(0);
  const [periodoAnio, setPeriodoAnio] = useState(anioActual());
  const [tabActive, setTabActive]     = useState<'precision'|'historial'>('precision');

  const [loading, setLoading]           = useState(true);
  const [equilibrio, setEquilibrio]     = useState<any>(null);
  const [inflacion, setInflacion]       = useState<any[]>([]);
  const [rentabilidad, setRentabilidad] = useState<{productos:any[];ganadores:any[];enRiesgo:any[]}>({productos:[],ganadores:[],enRiesgo:[]});
  const [cierres, setCierres]           = useState<any[]>([]);
  const [tickets, setTickets]           = useState<any[]>([]);
  const [soloPrecisos, setSoloPrecisos] = useState(false);
  const [verTodos, setVerTodos]         = useState(false);
  const [modal, setModal]               = useState<ModalT>(null);
  const [modalProd, setModalProd]       = useState<any>(null);
  const closeModal = () => { setModal(null); setModalProd(null); };

  // ── Nuevos estados ────────────────────────────────────────
  const [reservas,    setReservas]    = useState<any[]>([]);
  const [eventosAll,  setEventosAll]  = useState<any[]>([]);
  const [selectedCat, setSelectedCat]         = useState('');
  const [busquedaTabla, setBusquedaTabla]     = useState('');
  const [busquedaTablaFiltro, setBusquedaTablaFiltro] = useState('');
  // ── Estados para el tab Sistema Anterior ────────────────
  const [productosDB, setProductosDB]         = useState<any[]>([]);
  const [selectedMesOld, setSelectedMesOld]   = useState('');
  const [selectedDiaOld, setSelectedDiaOld]   = useState('');
  const [busquedaAnio, setBusquedaAnio]       = useState('');
  const [busquedaMes,  setBusquedaMes]        = useState('');

  // Debounce del buscador de tabla
  useEffect(() => {
    const t = setTimeout(() => setBusquedaTablaFiltro(busquedaTabla), 200);
    return () => clearTimeout(t);
  }, [busquedaTabla]);

  const mesParaAPI = useMemo(()=>{
    if (gran==='mes') return periodoMes;
    if (gran==='anio') return `${periodoAnio}-01`;
    const d=new Date(); d.setDate(d.getDate()+periodoSem*7); return mesKey(d);
  },[gran,periodoMes,periodoSem,periodoAnio]);

  useEffect(()=>{ cargar(); },[mesParaAPI, local]);

  // Venta cruzada entre locales: no depende del local activo (siempre
  // muestra ambas direcciones), se carga una sola vez.
  useEffect(() => {
    api.getVentaCruzada().then(r => { if (r?.ok) setCruces(r.cruces); }).catch(() => {});
  }, []);

  const cargar = async () => {
    setLoading(true);
    try {
      // Todo en paralelo — antes reservas/eventos/productos se pedían en
      // secuencia DESPUÉS del Promise.all principal, sumando sus latencias
      // una atrás de otra en vez de solaparse.
      const [eq, inf, rent, cRes, tRes, rRes, evRes, pRes] = await Promise.all([
        api.getEquilibrio(mesParaAPI, local),
        api.getInflacionInsumos(),
        api.getProductosRentabilidad(mesParaAPI, 100, local),
        api.getCierresTodos(local),
        api.getTickets({ local }),
        (api as any).getReservas?.().catch(() => null) ?? Promise.resolve(null),
        api.getEventosTodos().catch(() => null),
        api.getProductos().catch(() => null),
      ]);
      setEquilibrio(eq);
      setInflacion(inf?.insumos??[]);
      if (rent?.ok) setRentabilidad(rent);
      const cv = (cRes?.ok?cRes.cierres:[]).filter((c:any)=>esFechaValida(c.fecha||c.createdAt));
      setCierres(cv);
      setTickets(tRes?.ok?tRes.tickets:[]);
      if (Array.isArray(rRes)) setReservas(rRes);
      if (Array.isArray(evRes)) setEventosAll(evRes);
      if (Array.isArray(pRes)) setProductosDB(pRes);
    } finally { setLoading(false); }
  };

  const navegar = (dir:1|-1) => {
    if (gran==='mes') {
      const [y,m]=periodoMes.split('-').map(Number);
      const d=new Date(y,m-1+dir,1);
      if (d<FECHA_MIN) return;
      setPeriodoMes(mesKey(d));
    } else if (gran==='anio') {
      if (periodoAnio+dir<2025) return;
      setPeriodoAnio(p=>p+dir);
    } else { setPeriodoSem(p=>p+dir); }
  };

  const labelPeriodo = useMemo(()=>{
    if (gran==='mes') return nombreMes(periodoMes);
    if (gran==='anio') return String(periodoAnio);
    const d=new Date(); d.setDate(d.getDate()+periodoSem*7);
    const lun=new Date(d); lun.setDate(d.getDate()-d.getDay()+1);
    const dom=new Date(lun); dom.setDate(lun.getDate()+6);
    const fmt=(x:Date)=>`${x.getDate()} ${x.toLocaleDateString('es-PY',{month:'short'})}`;
    return `${fmt(lun)} – ${fmt(dom)}`;
  },[gran,periodoMes,periodoSem,periodoAnio]);

  // Gráfico contextual — SOLO tickets (estadísticas nuevas)
  const graficoDatos = useMemo(()=>{
    if (gran==='mes') {
      const [y,m]=periodoMes.split('-').map(Number);
      const diasMes=new Date(y,m,0).getDate();
      return Array.from({length:Math.ceil(diasMes/7)},(_,s)=>{
        const ini=s*7+1; const fin=Math.min(ini+6,diasMes);
        let total=0;
        tickets.forEach(t=>{ if(!t.cerradaEn)return; const td=new Date(t.cerradaEn); if(td.getFullYear()===y&&td.getMonth()+1===m&&td.getDate()>=ini&&td.getDate()<=fin)total+=t.totalCobrado||0; });
        return {label:`Sem ${s+1} (${ini}-${fin})`,Facturación:total};
      });
    }
    if (gran==='anio') {
      return Array.from({length:12},(_,i)=>{
        let total=0;
        tickets.forEach(t=>{ if(!t.cerradaEn)return; const td=new Date(t.cerradaEn); if(td.getFullYear()===periodoAnio&&td.getMonth()===i)total+=t.totalCobrado||0; });
        return {label:new Date(periodoAnio,i,1).toLocaleDateString('es-PY',{month:'short'}),Facturación:total};
      });
    }
    const base=new Date(); base.setDate(base.getDate()+periodoSem*7); base.setDate(base.getDate()-base.getDay()+1);
    return ['Lun','Mar','Mié','Jue','Vie','Sáb','Dom'].map((label,i)=>{
      const d=new Date(base); d.setDate(base.getDate()+i); let total=0;
      tickets.forEach(t=>{ if(!t.cerradaEn)return; if(new Date(t.cerradaEn).toDateString()===d.toDateString())total+=t.totalCobrado||0; });
      return {label:`${label} ${d.getDate()}`,Facturación:total};
    });
  },[gran,periodoMes,periodoAnio,periodoSem,tickets]);

  // Hora pico
  const horaPico = useMemo(()=>{
    const h:Record<number,number>={};
    tickets.forEach(t=>{ if(t.cerradaEn){const hr=new Date(t.cerradaEn).getHours(); h[hr]=(h[hr]||0)+1;} });
    return Array.from({length:15},(_,i)=>({hora:i+9,tickets:h[i+9]||0}));
  },[tickets]);

  // Mejor mes — SOLO tickets (estadísticas nuevas)
  const mejorMes = useMemo(()=>{
    const mapa:Record<string,number>={};
    tickets.forEach(t=>{ if(t.cerradaEn){const mk=mesKey(new Date(t.cerradaEn)); mapa[mk]=(mapa[mk]||0)+(t.totalCobrado||0);} });
    const ents=Object.entries(mapa).sort(([,a],[,b])=>b-a);
    if (!ents[0]) return null;
    const [mk,total]=ents[0]; const [y,m]=mk.split('-').map(Number);
    const prodCount:Record<string,number>={};
    tickets.filter(t=>t.cerradaEn&&new Date(t.cerradaEn).getFullYear()===y&&new Date(t.cerradaEn).getMonth()+1===m)
      .forEach(t=>(t.lineas||[]).forEach((l:any)=>{prodCount[l.producto]=(prodCount[l.producto]||0)+l.cantidad;}));
    const topProd=Object.entries(prodCount).sort(([,a],[,b])=>b-a)[0];
    const ganancia=tickets.filter(t=>t.cerradaEn&&new Date(t.cerradaEn).getFullYear()===y&&new Date(t.cerradaEn).getMonth()+1===m).reduce((a:number,t:any)=>a+(t.gananciaTotal||0),0);
    const porDia:Record<string,number>={};
    tickets.filter(t=>t.cerradaEn).forEach(t=>{ const d=new Date(t.cerradaEn); if(d.getFullYear()===y&&d.getMonth()+1===m){const k=d.toLocaleDateString('es-PY'); porDia[k]=(porDia[k]||0)+(t.totalCobrado||0);} });
    const mejorDia=Object.entries(porDia).sort(([,a],[,b])=>b-a)[0];
    return {mes:mk,total,ganancia,topProd:topProd?{nombre:topProd[0],cantidad:topProd[1]}:null,mejorDia:mejorDia?{dia:mejorDia[0],total:mejorDia[1]}:null};
  },[tickets]);

  // Stats histórico
  const statsHistorico = useMemo(()=>{
    let facturacion=0,unidades=0,mesas=0;
    const pc:Record<string,number>={};
    cierres.forEach(c=>{
      facturacion+=c.totalGeneral||0; mesas++;
      (c.mesas||[]).forEach((mesa:any)=>(mesa.items||mesa.filas||[]).forEach((item:any)=>{
        const nom=String(item?.consumicion||item?.producto||'').trim(); const cant=Number(item?.cantidad)||0;
        if(nom&&cant){unidades+=cant; pc[nom]=(pc[nom]||0)+cant;}
      }));
    });
    const ranking=Object.entries(pc).sort(([,a],[,b])=>b-a).slice(0,5).map(([nombre,cantidad])=>({nombre,cantidad}));
    return {facturacion,unidades,mesas,ranking,ticketProm:mesas>0?facturacion/mesas:0};
  },[cierres]);

  // Ganancia promedio por día / semana / mes — SOLO tickets (estadísticas
  // nuevas). El promedio es sobre los períodos que tuvieron al menos una
  // venta (no cuenta días/semanas/meses sin actividad como "ganancia 0").
  const gananciaPromedios = useMemo(() => {
    const porDia: Record<string, number> = {};
    const porSemana: Record<string, number> = {};
    const porMesLocal: Record<string, number> = {};
    tickets.forEach(t => {
      if (!t.cerradaEn) return;
      const d = new Date(t.cerradaEn);
      const g = t.gananciaTotal || 0;
      porDia[diaKey(d)]           = (porDia[diaKey(d)]           || 0) + g;
      porSemana[semanaKey(d)]     = (porSemana[semanaKey(d)]     || 0) + g;
      porMesLocal[mesKey(d)]      = (porMesLocal[mesKey(d)]      || 0) + g;
    });
    const promedio = (mapa: Record<string, number>) => {
      const valores = Object.values(mapa);
      return valores.length > 0 ? valores.reduce((a, b) => a + b, 0) / valores.length : 0;
    };
    return {
      porDia:    promedio(porDia),
      porSemana: promedio(porSemana),
      porMes:    promedio(porMesLocal),
      diasConVentas:    Object.keys(porDia).length,
      semanasConVentas: Object.keys(porSemana).length,
      mesesConVentas:   Object.keys(porMesLocal).length,
    };
  }, [tickets]);

  // Solo productos con tickets reales — sin mezcla con datos viejos
  const todosProductos = useMemo(()=> rentabilidad.productos, [rentabilidad.productos]);
  const cards = verTodos ? todosProductos : todosProductos.slice(0,3);

  // ── Canal breakdown (Mesas / Delivery / Reservas / A Retirar) ──
  const canalStats = useMemo(() => {
    const sumK = (arr: any[], k: string) => arr.reduce((a,t) => a + (t[k]||0), 0);
    const mesas    = tickets.filter(t => t.canal === 'mesa');
    const delivery = tickets.filter(t => t.canal === 'delivery');
    return {
      mesas:    { count: mesas.length,    facturacion: sumK(mesas,    'totalCobrado'), ganancia: sumK(mesas,    'gananciaTotal') },
      delivery: { count: delivery.length, facturacion: sumK(delivery, 'totalCobrado'), ganancia: sumK(delivery, 'gananciaTotal') },
      reservas: { count: reservas.length, facturacion: reservas.reduce((a:number,r:any) => a+(r.senia||0), 0), ganancia: 0 },
      retiro:   { count: 0, facturacion: 0, ganancia: 0 },
    };
  }, [tickets, reservas]);

  // ── Venta cruzada entre locales: productos "originarios" de un local
  // que terminaron vendidos por el otro (stock/menú compartido) ────────
  const crucesStats = useMemo(() => {
    const porDireccion: Record<string, { localVendedor: Local; localOrigen: Local; cantidad: number; facturacion: number }> = {};
    cruces.forEach((c: any) => {
      const key = `${c.localVendedor}->${c.localOrigen}`;
      if (!porDireccion[key]) porDireccion[key] = { localVendedor: c.localVendedor, localOrigen: c.localOrigen, cantidad: 0, facturacion: 0 };
      porDireccion[key].cantidad    += c.cantidad;
      porDireccion[key].facturacion += c.facturacion;
    });
    const filtrados = busquedaCruces.trim()
      ? cruces.filter((c: any) => c.producto.toLowerCase().includes(busquedaCruces.trim().toLowerCase()))
      : cruces;
    return { direcciones: Object.values(porDireccion), filtrados };
  }, [cruces, busquedaCruces]);

  // ── Estadísticas de Eventos ───────────────────────────────
  const eventosStats = useMemo(() => {
    const total      = eventosAll.length;
    const pagados    = eventosAll.filter(e => e.pagado);
    const pendientes = eventosAll.filter(e => !e.pagado);
    const facturacionTotal = pagados.reduce((a, e) => a + Number(e.total || 0), 0);
    const seniaTotal       = eventosAll.reduce((a, e) => a + Number(e.senia || 0), 0);
    const promPorEvento    = pagados.length > 0 ? facturacionTotal / pagados.length : 0;
    const conDecoracion    = eventosAll.filter(e => e.decoracion).length;
    const totalMenus       = eventosAll.reduce((a, e) => a + (e.menus?.length || 0), 0);
    const promMenus        = total > 0 ? totalMenus / total : 0;
    // Próximo evento pendiente
    const proximos = pendientes
      .filter(e => e.fecha)
      .sort((a, b) => a.fecha.localeCompare(b.fecha));
    const proximoEvento = proximos[0] || null;
    // Método de pago más usado
    const metMap: Record<string, number> = {};
    pagados.forEach(e => { if (e.metodoPago) metMap[e.metodoPago] = (metMap[e.metodoPago] || 0) + 1; });
    const metodoPagoTop = Object.entries(metMap).sort(([,a],[,b]) => b - a)[0]?.[0] || null;
    // Evento más rentable
    const masRentable = [...pagados].sort((a, b) => Number(b.total || 0) - Number(a.total || 0))[0] || null;
    return {
      total, pagados: pagados.length, pendientes: pendientes.length,
      facturacionTotal, seniaTotal, promPorEvento, conDecoracion,
      promMenus, proximoEvento, metodoPagoTop, masRentable,
    };
  }, [eventosAll]);

  // ── Tabla de productos desde tickets ─────────────────────
  const productoTablaData = useMemo(() => {
    const map: Record<string,any> = {};
    tickets.forEach(t => {
      (t.lineas||[]).forEach((l:any) => {
        if (!map[l.producto]) map[l.producto] = { nombre:l.producto, categoria:l.categoria||'', cantidad:0, total:0, costoTotal:0, ganancia:0 };
        map[l.producto].cantidad  += l.cantidad;
        map[l.producto].total     += l.totalLinea||0;
        map[l.producto].costoTotal += (l.costoTotalUnitario||0)*l.cantidad;
        map[l.producto].ganancia  += l.gananciaLinea||0;
      });
    });
    const diasPer = gran==='semana' ? 7 : gran==='anio' ? 365 : (() => {
      const [y,m] = periodoMes.split('-').map(Number);
      return new Date(y, m, 0).getDate();
    })();
    return Object.values(map).map((p:any) => ({
      ...p,
      total:     Math.round(p.total),
      costoTotal:Math.round(p.costoTotal),
      ganancia:  Math.round(p.ganancia),
      margenPct: p.total>0 ? Math.round((p.ganancia/p.total)*100) : 0,
      precioUnit:p.cantidad>0 ? Math.round(p.total/p.cantidad) : 0,
      costoUnit: p.cantidad>0 ? Math.round(p.costoTotal/p.cantidad) : 0,
      promDiario:  (p.cantidad/Math.max(1,diasPer)).toFixed(2),
      promSemanal: (p.cantidad/Math.max(1,diasPer/7)).toFixed(2),
      promMensual: (p.cantidad/Math.max(1,diasPer/30.44)).toFixed(2),
    })).sort((a:any,b:any) => b.cantidad-a.cantidad);
  }, [tickets, gran, periodoMes, periodoAnio]);

  const tablaFiltrada = useMemo(() =>
    productoTablaData.filter(p => p.nombre.toLowerCase().includes(busquedaTablaFiltro.toLowerCase())),
    [productoTablaData, busquedaTablaFiltro]
  );

  // ── Categorías disponibles + top por categoría ────────────
  const categoriasDisponibles = useMemo(() => {
    const cats = new Set<string>();
    productoTablaData.forEach((p:any) => { if (p.categoria) cats.add(p.categoria); });
    return Array.from(cats).sort();
  }, [productoTablaData]);

  const topPorCategoria = useMemo(() => {
    if (!selectedCat) return [];
    return productoTablaData.filter((p:any) => p.categoria === selectedCat).slice(0, 3);
  }, [productoTablaData, selectedCat]);

  // ── Hora pico (solo horario del local: 17:00–01:00) ───────
  const horaPicoLocal = useMemo(() => {
    const h: Record<number,number> = {};
    tickets.forEach(t => { if (t.cerradaEn) { const hr = new Date(t.cerradaEn).getHours(); h[hr]=(h[hr]||0)+1; } });
    return HORAS_LOCAL.map(hora => ({
      hora,
      label: hora === 0 ? '00:00' : `${hora}:00`,
      tickets: h[hora]||0,
    }));
  }, [tickets]);

  // ── Días pico (Mar–Dom, lunes cerrado) ───────────────────
  const diasPicoData = useMemo(() => {
    const map: Record<number,{tickets:number;facturacion:number}> = {};
    tickets.forEach(t => {
      if (!t.cerradaEn) return;
      const dow = new Date(t.cerradaEn).getDay();
      if (!map[dow]) map[dow] = {tickets:0, facturacion:0};
      map[dow].tickets++;
      map[dow].facturacion += t.totalCobrado||0;
    });
    return DIAS_LOCAL.map(d => ({
      label:       d.label,
      Tickets:     map[d.dow]?.tickets     || 0,
      Facturación: map[d.dow]?.facturacion || 0,
    }));
  }, [tickets]);

  // ── Exportar tabla de productos ───────────────────────────
  const exportarTablaProductos = () => {
    const rows = tablaFiltrada.map((p,i) => ({
      '#':                  i+1,
      'Producto':           p.nombre,
      'Categoría':          p.categoria||'',
      'Cantidad':           p.cantidad,
      'Precio Unit (Gs)':   p.precioUnit,
      'Costo Unit (Gs)':    p.costoUnit,
      'Total Vendido (Gs)': p.total,
      'Costo Total (Gs)':   p.costoTotal,
      'Ganancia Real (Gs)': p.ganancia,
      'Margen (%)':         p.margenPct,
      'Prom. Diario':       p.promDiario,
      'Prom. Semanal':      p.promSemanal,
      'Prom. Mensual':      p.promMensual,
    }));
    const ws = XLSX.utils.json_to_sheet(rows);
    ws['!cols'] = [{wch:4},{wch:28},{wch:16},{wch:10},{wch:16},{wch:16},{wch:18},{wch:16},{wch:18},{wch:10},{wch:13},{wch:13},{wch:13}];
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Productos');
    XLSX.writeFile(wb, `productos_${labelPeriodo.replace(/[^a-zA-Z0-9]/g,'_')}.xlsx`);
  };

  // ── Sistema Anterior: memos ───────────────────────────────
  const mapaProductos  = useMemo(() => armarMapaProductos(productosDB), [productosDB]);
  const stats2026      = useMemo(() => calcularStats(cierres.filter(c=>getYear(c)===2026), mapaProductos), [cierres, mapaProductos]);
  const mesesDisp      = useMemo(() => obtenerMesesDisponibles(cierres), [cierres]);
  const statsMesOld    = useMemo(() => selectedMesOld ? calcularStats(filtrarPorMes(cierres, selectedMesOld), mapaProductos) : null, [selectedMesOld, cierres, mapaProductos]);
  const diasDelMesOld  = useMemo(() => statsMesOld ? Object.keys(statsMesOld.porDia).filter(d=>d.startsWith(selectedMesOld)).sort() : [], [statsMesOld, selectedMesOld]);
  const statsDiaOld    = useMemo(() => (selectedDiaOld && statsMesOld) ? statsMesOld.porDia[selectedDiaOld]||null : null, [selectedDiaOld, statsMesOld]);
  const graficoPorMes  = useMemo(() => Object.entries(stats2026.facturacionPorMes).sort(([a],[b])=>a.localeCompare(b)).map(([mk,v])=>({label:nombreMesCorto(mk),Facturación:v})), [stats2026]);

  if (loading) return (
    <div className="flex items-center justify-center min-h-[60vh]">
      <div className="text-center space-y-4">
        <div className="w-12 h-12 border-4 border-lila border-t-transparent rounded-full animate-spin mx-auto"/>
        <p className="text-gray-400 font-bold text-sm">Calculando estadísticas...</p>
      </div>
    </div>
  );

  return (
    <div className="space-y-4">

      {/* ── Modales ────────────────────────────────────── */}
      <AnimatePresence>
        {modal==='producto'&&modalProd&&(
          <Modal title={modalProd.nombre} subtitle={modalProd.categoria||undefined} onClose={closeModal}>
            <div className="space-y-4">
              <div className="grid grid-cols-3 divide-x divide-gray-100 bg-gray-50 rounded-2xl overflow-hidden">
                <div className="px-3 py-4 text-center">
                  <p className="text-[9px] font-black text-gray-400 uppercase tracking-widest mb-1">Ganancia real</p>
                  <p className={`font-black text-sm ${modalProd.gananciaTotal>=0?'text-green-600':'text-red-500'}`}>{gs(modalProd.gananciaTotal)}</p>
                </div>
                <div className="px-3 py-4 text-center">
                  <p className="text-[9px] font-black text-gray-400 uppercase tracking-widest mb-1">Margen</p>
                  <p className={`text-3xl font-black ${modalProd.margenPct>=30?'text-green-600':modalProd.margenPct>=15?'text-amber-500':'text-red-500'}`}>{pct(modalProd.margenPct)}</p>
                </div>
                <div className="px-3 py-4 text-center">
                  <p className="text-[9px] font-black text-gray-400 uppercase tracking-widest mb-1">Uds</p>
                  <p className="text-2xl font-black text-gray-900">{modalProd.cantidad}</p>
                </div>
              </div>
              <div className={`rounded-2xl px-4 py-3 flex items-center gap-2 ${modalProd.margenPct>=20?'bg-green-50 border border-green-200':'bg-red-50 border border-red-200'}`}>
                <span className="text-xl">{modalProd.margenPct>=20?'✅':'⚠️'}</span>
                <p className={`font-black text-sm ${modalProd.margenPct>=20?'text-green-700':'text-red-600'}`}>
                  {modalProd.margenPct>=20?'Este producto es rentable.':'Este producto necesita atención.'}
                </p>
              </div>
              {modalProd.sugerencia&&(
                <div className="bg-amber-50 border border-amber-200 rounded-2xl px-4 py-3 flex gap-2">
                  <AlertTriangle size={14} className="text-amber-500 shrink-0 mt-0.5"/>
                  <p className="text-xs text-amber-700 font-medium leading-relaxed">{modalProd.sugerencia}</p>
                </div>
              )}
            </div>
          </Modal>
        )}
        {modal==='ganadores'&&(
          <Modal title="Tus Ganadores" subtitle="Mayor dinero neto" onClose={closeModal}>
            <div className="space-y-3">
              {rentabilidad.ganadores.map((p,i)=>(
                <div key={p.nombre} className="flex items-center gap-3 p-3 bg-amber-50 rounded-2xl">
                  <div className={`w-7 h-7 rounded-full flex items-center justify-center font-black text-xs text-white shrink-0 ${i===0?'bg-amber-400':i===1?'bg-gray-400':'bg-orange-300'}`}>{i+1}</div>
                  <div className="flex-1 min-w-0"><p className="font-black text-gray-900 text-sm truncate">{p.nombre}</p><p className="text-[10px] text-gray-500">{p.cantidad} uds · {pct(p.margenPct)}</p></div>
                  <p className="font-black text-green-600 text-sm shrink-0">{gs(p.gananciaTotal)}</p>
                </div>
              ))}
            </div>
          </Modal>
        )}
        {modal==='enriesgo'&&(
          <Modal title="En Riesgo" subtitle="Mucha venta, poco margen" onClose={closeModal}>
            <div className="space-y-3">
              {rentabilidad.enRiesgo.length===0
                ? <p className="text-center text-gray-400 py-6 italic text-sm">Sin productos en riesgo</p>
                : rentabilidad.enRiesgo.map(p=>(
                  <div key={p.nombre} className="p-3 bg-red-50 rounded-2xl space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <p className="font-black text-gray-900 text-sm flex-1 truncate">{p.nombre}</p>
                      <span className="font-black text-red-500 shrink-0">{pct(p.margenPct)}</span>
                    </div>
                    <p className="text-[10px] text-gray-500">{p.cantidad} uds · {gs(p.facturacionTotal)} facturado</p>
                    {p.sugerencia&&<p className="text-[10px] text-amber-700 font-medium border-t border-red-100 pt-1.5">{p.sugerencia}</p>}
                  </div>
                ))
              }
            </div>
          </Modal>
        )}
        {modal==='inflacion'&&(
          <Modal title="Inflación de Insumos" subtitle="Variación CPP entre compras" onClose={closeModal}>
            <div className="space-y-4">
              {inflacion.length===0
                ? <p className="text-center text-gray-400 py-6 italic text-sm">Sin variaciones detectadas</p>
                : inflacion.map((ins,i)=>(
                  <div key={ins.insumoId} className="space-y-2">
                    <div className="flex justify-between items-start">
                      <div><p className="font-black text-gray-900">{ins.nombre}</p><p className="text-[10px] text-gray-400">{ins.productosAfectados.join(', ')}</p></div>
                      <span className="font-black text-red-500 text-lg">+{ins.variacionPct}%</span>
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <div className="bg-gray-50 rounded-xl p-2 text-center"><p className="text-[9px] text-gray-400 font-black uppercase tracking-widest">Antes</p><p className="font-black text-gray-600">Gs. {gsN(ins.precioAnterior)}</p></div>
                      <div className="bg-red-50 rounded-xl p-2 text-center"><p className="text-[9px] text-gray-400 font-black uppercase tracking-widest">Ahora</p><p className="font-black text-red-600">Gs. {gsN(ins.precioActual)}</p></div>
                    </div>
                    {i<inflacion.length-1&&<div className="border-b border-gray-100"/>}
                  </div>
                ))
              }
            </div>
          </Modal>
        )}
        {modal==='supervivencia'&&equilibrio?.ok&&(
          <Modal title="Indicador de supervivencia" subtitle="Detalle del punto de equilibrio" onClose={closeModal}>
            <div className="space-y-3">
              <div className="grid grid-cols-2 gap-2">
                <div className="bg-lila-suave rounded-2xl p-3 text-center"><p className="text-[9px] font-black text-lila uppercase tracking-widest">Ganancia real</p><p className="font-black text-lila-oscuro">{gs(equilibrio.gananciaReal)}</p></div>
                <div className="bg-gray-50 rounded-2xl p-3 text-center"><p className="text-[9px] font-black text-gray-400 uppercase tracking-widest">Costos fijos</p><p className="font-black text-gray-900">{gs(equilibrio.totalGastosFijos)}</p></div>
              </div>
              {equilibrio.gastosFijos?.length>0&&(
                <div className="space-y-2">
                  <p className="text-[10px] font-black text-gray-400 uppercase tracking-widest">Detalle costos fijos</p>
                  {equilibrio.gastosFijos.map((g:any,i:number)=>(
                    <div key={i} className="flex justify-between text-sm py-1.5 border-b border-gray-50 last:border-0">
                      <span className="text-gray-600">{g.descripcion}</span><span className="font-black">{gs(g.monto)}</span>
                    </div>
                  ))}
                </div>
              )}
              {equilibrio.totalGastosFijos===0&&<p className="text-xs text-gray-400 italic text-center bg-gray-50 rounded-xl py-3">Sin gastos fijos cargados. Agregá en el módulo <strong>Costos</strong>.</p>}
            </div>
          </Modal>
        )}
        {modal==='horapico'&&(
          <Modal title="Hora Pico" subtitle="Top horas con más tickets" onClose={closeModal}>
            <div className="space-y-3">
              {[...horaPico].sort((a,b)=>b.tickets-a.tickets).slice(0,3).filter(h=>h.tickets>0).length===0
                ? <p className="text-gray-400 italic text-sm text-center py-6">Sin datos de hora pico aún</p>
                : [...horaPico].sort((a,b)=>b.tickets-a.tickets).slice(0,3).filter(h=>h.tickets>0).map((h,i)=>(
                  <div key={h.hora} className="flex items-center gap-3 p-3 bg-lila-suave rounded-2xl">
                    <div className="w-7 h-7 rounded-full bg-lila flex items-center justify-center font-black text-white text-xs shrink-0">{i+1}</div>
                    <p className="font-black text-gray-900 flex-1">{h.hora}:00 – {h.hora+1}:00 hs</p>
                    <p className="font-black text-lila-oscuro shrink-0">{h.tickets} tickets</p>
                  </div>
                ))
              }
            </div>
          </Modal>
        )}
        {modal==='mejormes'&&mejorMes&&(
          <Modal title={`Mejor mes: ${nombreMes(mejorMes.mes)}`} onClose={closeModal}>
            <div className="space-y-3">
              <div className="grid grid-cols-2 gap-2">
                <div className="bg-lila-suave rounded-2xl p-3 text-center"><p className="text-[9px] font-black text-lila uppercase tracking-widest">Facturación</p><p className="font-black text-lila-oscuro">{gs(mejorMes.total)}</p></div>
                <div className="bg-green-50 rounded-2xl p-3 text-center"><p className="text-[9px] font-black text-gray-400 uppercase tracking-widest">Ganancia real</p><p className="font-black text-green-600">{gs(mejorMes.ganancia)}</p></div>
              </div>
              {mejorMes.topProd&&<div className="bg-amber-50 rounded-2xl p-3 flex items-center justify-between gap-2"><div><p className="text-[10px] font-black text-gray-400 uppercase tracking-widest">Más vendido</p><p className="font-black text-gray-900">{mejorMes.topProd.nombre}</p></div><p className="font-black text-amber-700 shrink-0">{mejorMes.topProd.cantidad} uds</p></div>}
              {mejorMes.mejorDia&&<div className="bg-gray-50 rounded-2xl p-3 flex items-center justify-between gap-2"><div><p className="text-[10px] font-black text-gray-400 uppercase tracking-widest">Mejor día</p><p className="font-black text-gray-900">{mejorMes.mejorDia.dia}</p></div><p className="font-black text-gray-700 shrink-0">{gs(mejorMes.mejorDia.total)}</p></div>}
            </div>
          </Modal>
        )}
      </AnimatePresence>

      {/* ════════════════════════════════════════════════
          HEADER
      ════════════════════════════════════════════════ */}
      <div className="flex items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-black text-gray-900">Estadísticas</h1>
          <p className="text-xs text-gray-400 font-bold mt-0.5">{tickets.length} tickets con snapshots · datos desde dic 2025</p>
        </div>
        {/* Tabs estilo imagen: botones rectangulares con borde */}
        <div className="flex gap-0 border border-gray-200 rounded-xl overflow-hidden shrink-0">
          <button onClick={()=>setTabActive('precision')}
            className={`px-4 py-2 text-sm font-black transition-all ${tabActive==='precision'?'bg-lila text-white':'bg-white text-gray-600 hover:bg-gray-50'}`}>
            📊 Estadísticas Nuevas
          </button>
          <button onClick={()=>setTabActive('historial')}
            className={`px-4 py-2 text-sm font-black transition-all border-l border-gray-200 ${tabActive==='historial'?'bg-lila text-white':'bg-white text-gray-600 hover:bg-gray-50'}`}>
            📁 Sistema Anterior
          </button>
        </div>
      </div>

      {/* Banner */}
      <div className="bg-lila-suave border border-lila/20 rounded-2xl px-4 py-3 flex gap-3 items-center">
        <div className="w-4 h-4 rounded-full bg-lila flex items-center justify-center shrink-0">
          <div className="w-1.5 h-1.5 rounded-full bg-white"/>
        </div>
        <p className="text-xs text-lila-oscuro font-medium leading-relaxed">
          Datos con snapshots desde <strong>dic 2025</strong>. Registros anteriores o con fechas inválidas excluidos.
          El historial viejo (sin costos de producción) está disponible en la pestaña "Historial de ventas".
        </p>
      </div>

      <AnimatePresence mode="wait">

        {/* ════════════════════════════════════════════════
            TAB: ANÁLISIS DE PRECISIÓN
        ════════════════════════════════════════════════ */}
        {tabActive==='precision'&&(
          <motion.div key="precision" initial={{opacity:0,y:6}} animate={{opacity:1,y:0}} exit={{opacity:0}} className="space-y-4">

            {/* FILA 1: Selector período (izq) + KPI Ganancia Real (der) */}
            <div className="grid grid-cols-1 lg:grid-cols-5 gap-4">

              {/* Selector período — 3 cols */}
              <div className="lg:col-span-3 bg-white rounded-2xl border border-gray-100 shadow-sm p-5 space-y-4">
                {/* Controles */}
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-[10px] font-black text-gray-400 uppercase tracking-widest">Ver por</span>
                  {(['semana','mes','anio'] as Gran[]).map(g=>(
                    <button key={g} onClick={()=>setGran(g)}
                      className={`px-3 py-1.5 rounded-lg text-xs font-black transition-all border ${gran===g?'bg-lila text-white border-lila':'bg-white text-gray-500 border-gray-200 hover:border-lila/50'}`}>
                      {g==='semana'?'Semana':g==='mes'?'Mes':'Año'}
                    </button>
                  ))}
                  {/* Nav */}
                  <div className="flex items-center gap-1 border border-gray-200 rounded-lg overflow-hidden">
                    <button onClick={()=>navegar(-1)} className="px-2 py-1.5 hover:bg-gray-50 transition-colors text-gray-500"><ChevronLeft size={15}/></button>
                    <span className="px-3 text-sm font-black text-gray-900 min-w-[110px] text-center">{labelPeriodo}</span>
                    <button onClick={()=>navegar(1)} className="px-2 py-1.5 hover:bg-gray-50 transition-colors text-gray-500"><ChevronRight size={15}/></button>
                  </div>
                  {[{l:'Este mes',a:()=>{setGran('mes');setPeriodoMes(mesActual());}},{l:'Este año',a:()=>{setGran('anio');setPeriodoAnio(anioActual());}},{l:'Todo',a:()=>{setGran('anio');setPeriodoAnio(anioActual());}}].map(a=>(
                    <button key={a.l} onClick={a.a} className="px-3 py-1.5 rounded-lg text-xs font-black border border-gray-200 bg-white text-gray-500 hover:border-lila/50 transition-all">{a.l}</button>
                  ))}
                </div>
                {/* Info período */}
                <div className="flex items-center gap-2 bg-gray-50 rounded-xl px-3 py-2">
                  <div className="w-1.5 h-1.5 rounded-full bg-lila shrink-0"/>
                  <p className="text-[11px] text-gray-500 font-medium">
                    Mostrando <span className="font-black text-gray-900">{labelPeriodo}</span> · {tickets.length} tickets · datos con snapshots completos
                  </p>
                </div>
                {/* Gráfico de barras contextual */}
                <div>
                  <p className="text-[10px] font-black text-gray-400 uppercase tracking-widest mb-2">
                    Facturación · {gran==='mes'?periodoMes:gran==='anio'?String(periodoAnio):labelPeriodo} ({gran==='mes'?'por semana':gran==='anio'?'por mes':'por día'})
                  </p>
                  <ResponsiveContainer width="100%" height={120}>
                    <BarChart data={graficoDatos} margin={{top:4,right:0,left:0,bottom:0}}>
                      <XAxis dataKey="label" tick={{fontSize:9,fill:'#9ca3af'}} tickLine={false} axisLine={false}/>
                      <RTooltip content={<ChartTip/>}/>
                      <Bar dataKey="Facturación" fill="#9b6dff" radius={[4,4,0,0]}/>
                    </BarChart>
                  </ResponsiveContainer>
                  <p className="text-[10px] text-gray-400 mt-1">
                    {gran==='anio'?'12 barras (una por mes)':gran==='mes'?`${graficoDatos.length} semanas del mes`:'7 barras (una por día)'}
                  </p>
                </div>
              </div>

              {/* KPI Ganancia Real — 2 cols */}
              <div className="lg:col-span-2 bg-white rounded-2xl border border-gray-100 shadow-sm p-5 space-y-4">
                <p className="text-[10px] font-black text-gray-400 uppercase tracking-widest">Ganancia real del mes — desde snapshots</p>
                <div>
                  <p className="text-5xl font-black text-lila-oscuro leading-none">{gs(equilibrio?.gananciaReal??0)}</p>
                  <p className="text-lila font-black text-lg mt-2">
                    {equilibrio?.facturacion>0?pct(Math.round(equilibrio.gananciaReal/equilibrio.facturacion*100)):'—'} margen
                  </p>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  {[
                    {label:'Facturación', value:gs(equilibrio?.facturacion??0)},
                    {label:'Tickets',     value:String(equilibrio?.tickets??0)},
                    {label:'Local',       value:`${equilibrio?.local??0} mesas`},
                    {label:'Delivery',    value:`${equilibrio?.delivery??0} pedidos`},
                  ].map(k=>(
                    <div key={k.label} className="bg-gray-50 rounded-xl px-3 py-2">
                      <p className="text-[9px] font-black text-gray-400 uppercase tracking-widest">{k.label}</p>
                      <p className="font-black text-gray-900 text-sm mt-0.5">{k.value}</p>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            {/* Ganancia promedio por día / semana / mes — SOLO tickets reales */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              {[
                { label: 'Ganancia promedio / día',    value: gananciaPromedios.porDia,    n: gananciaPromedios.diasConVentas,    unidad: 'días' },
                { label: 'Ganancia promedio / semana', value: gananciaPromedios.porSemana, n: gananciaPromedios.semanasConVentas, unidad: 'semanas' },
                { label: 'Ganancia promedio / mes',    value: gananciaPromedios.porMes,    n: gananciaPromedios.mesesConVentas,   unidad: 'meses' },
              ].map(k => (
                <div key={k.label} className="bg-white rounded-2xl border border-gray-100 shadow-sm p-5">
                  <p className="text-[10px] font-black text-gray-400 uppercase tracking-widest">{k.label}</p>
                  <p className="text-3xl font-black text-lila-oscuro mt-1">{gs(k.value)}</p>
                  <p className="text-xs text-gray-400 font-semibold mt-1">
                    {k.n > 0 ? `Promedio sobre ${k.n} ${k.unidad} con ventas` : 'Todavía sin ventas registradas'}
                  </p>
                </div>
              ))}
            </div>

            {/* ── CANALES: Mesas / Delivery / Reservas / A Retirar ── */}
            <div className="grid grid-cols-2 xl:grid-cols-4 gap-4">
              {[
                { key:'mesas',    label:'Mesas (Salón)',   icon:'🍽️', bg:'bg-lila-suave',  color:'text-lila-oscuro',  data: canalStats.mesas,    unit:'mesas' },
                { key:'delivery', label:'Delivery (4 slots)', icon:'🛵', bg:'bg-blue-50',     color:'text-blue-700',    data: canalStats.delivery,  unit:'pedidos' },
                { key:'reservas', label:'Reservas',        icon:'📅', bg:'bg-amber-50',    color:'text-amber-700',   data: canalStats.reservas, unit:'reservas',
                  note: 'Seña cobrada · ganancia neta próximamente' },
                { key:'retiro',   label:'A Retirar',       icon:'🏃', bg:'bg-emerald-50',  color:'text-emerald-700', data: canalStats.retiro,   unit:'pedidos',
                  note: 'Próximamente — pendiente integración ticket' },
              ].map(c => (
                <div key={c.key} className={`${c.bg} rounded-2xl p-4 space-y-3`}>
                  <div className="flex items-center gap-2">
                    <span className="text-xl">{c.icon}</span>
                    <p className="text-[10px] font-black text-gray-500 uppercase tracking-widest leading-tight">{c.label}</p>
                  </div>
                  <div className="space-y-2">
                    <div>
                      <p className="text-[9px] font-black text-gray-400 uppercase tracking-widest">Facturación</p>
                      <p className={`font-black text-sm ${c.color}`}>Gs. {(c.data.facturacion||0).toLocaleString('es-PY')}</p>
                    </div>
                    <div>
                      <p className="text-[9px] font-black text-gray-400 uppercase tracking-widest">Ganancia Neta</p>
                      <p className={`text-xl font-black ${c.data.ganancia>=0?'text-green-600':'text-red-500'}`}>
                        Gs. {Math.round(c.data.ganancia||0).toLocaleString('es-PY')}
                      </p>
                    </div>
                    <p className="text-[10px] text-gray-400">{c.data.count} {c.unit}</p>
                    {c.note && <p className="text-[9px] text-gray-400 italic leading-tight">{c.note}</p>}
                  </div>
                </div>
              ))}
            </div>

            {/* ── VENTA CRUZADA ENTRE LOCALES ──────────────────── */}
            <div className="bg-white rounded-2xl border border-gray-100 shadow-sm overflow-hidden">
              <div className="flex items-center gap-3 px-5 py-4 border-b border-gray-100">
                <div className="w-9 h-9 bg-gray-100 rounded-xl flex items-center justify-center shrink-0">
                  <ArrowRightLeft size={18} className="text-gray-600"/>
                </div>
                <div>
                  <p className="font-black text-gray-900">Venta Cruzada entre Locales</p>
                  <p className="text-[10px] text-gray-400 font-bold uppercase tracking-widest">Productos de un local vendidos por el otro</p>
                </div>
                <div className="ml-auto flex items-center gap-2">
                  <span className="bg-gray-100 text-gray-600 font-black text-xs px-2.5 py-1 rounded-full">
                    {cruces.length} producto{cruces.length !== 1 ? 's' : ''}
                  </span>
                </div>
              </div>

              {cruces.length === 0 ? (
                <div className="py-10 text-center text-gray-300 italic text-sm">
                  Sin ventas cruzadas registradas todavía
                </div>
              ) : (
                <div className="p-5 space-y-4">
                  {/* Resumen por dirección */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {crucesStats.direcciones.map((d) => (
                      <div key={`${d.localVendedor}-${d.localOrigen}`} className="bg-gray-50 rounded-2xl p-4 space-y-1">
                        <p className="text-xs font-black text-gray-700 flex items-center gap-1.5 flex-wrap">
                          <Store size={13} className="text-lila"/> {LOCAL_LABELS[d.localVendedor]}
                          <ArrowRightLeft size={12} className="text-gray-400"/>
                          vendió de {LOCAL_LABELS[d.localOrigen]}
                        </p>
                        <p className="text-xl font-black text-lila-oscuro">Gs. {Math.round(d.facturacion).toLocaleString('es-PY')}</p>
                        <p className="text-[10px] text-gray-400 font-bold">{d.cantidad} unidades vendidas</p>
                      </div>
                    ))}
                  </div>

                  {/* Tabla de detalle por producto */}
                  <div className="space-y-2">
                    <div className="relative">
                      <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-300"/>
                      <input type="text" placeholder="Buscar producto..." value={busquedaCruces}
                        onChange={e => setBusquedaCruces(e.target.value)}
                        className="w-full pl-9 pr-3 py-2 border border-gray-100 rounded-xl text-sm font-medium focus:ring-2 focus:ring-lila outline-none bg-gray-50" />
                    </div>
                    <div className="max-h-72 overflow-y-auto custom-scrollbar border border-gray-100 rounded-xl">
                      <table className="w-full text-sm">
                        <thead className="sticky top-0 bg-gray-50">
                          <tr className="text-left">
                            <th className="px-3 py-2 text-[9px] font-black text-gray-400 uppercase tracking-widest">Producto</th>
                            <th className="px-3 py-2 text-[9px] font-black text-gray-400 uppercase tracking-widest">Vendido por</th>
                            <th className="px-3 py-2 text-[9px] font-black text-gray-400 uppercase tracking-widest">Es de</th>
                            <th className="px-3 py-2 text-right text-[9px] font-black text-gray-400 uppercase tracking-widest">Cant.</th>
                            <th className="px-3 py-2 text-right text-[9px] font-black text-gray-400 uppercase tracking-widest">Facturación</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-gray-50">
                          {crucesStats.filtrados.map((c: any, i: number) => (
                            <tr key={i} className="hover:bg-gray-50">
                              <td className="px-3 py-2 font-bold text-gray-800">{c.producto}</td>
                              <td className="px-3 py-2 text-gray-500">{LOCAL_LABELS[c.localVendedor as Local]}</td>
                              <td className="px-3 py-2 text-gray-500">{LOCAL_LABELS[c.localOrigen as Local]}</td>
                              <td className="px-3 py-2 text-right font-bold text-gray-700">{c.cantidad}</td>
                              <td className="px-3 py-2 text-right font-black text-lila-oscuro">Gs. {Math.round(c.facturacion).toLocaleString('es-PY')}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </div>
              )}
            </div>

            {/* ── EVENTOS ─────────────────────────────────────── */}
            <div className="bg-white rounded-2xl border border-gray-100 shadow-sm overflow-hidden">
              <div className="flex items-center gap-3 px-5 py-4 border-b border-gray-100">
                <div className="w-9 h-9 bg-purple-100 rounded-xl flex items-center justify-center shrink-0">
                  <PartyPopper size={18} className="text-purple-600"/>
                </div>
                <div>
                  <p className="font-black text-gray-900">Eventos Especiales</p>
                  <p className="text-[10px] text-gray-400 font-bold uppercase tracking-widest">Estadísticas acumuladas</p>
                </div>
                <div className="ml-auto flex items-center gap-2">
                  <span className="bg-purple-100 text-purple-700 font-black text-xs px-2.5 py-1 rounded-full">
                    {eventosStats.total} en total
                  </span>
                </div>
              </div>

              {eventosStats.total === 0 ? (
                <div className="py-10 text-center text-gray-300 italic text-sm">
                  Aún no hay eventos registrados
                </div>
              ) : (
                <div className="p-5 space-y-4">

                  {/* KPIs principales */}
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                    <div className="bg-purple-50 rounded-2xl px-4 py-3 text-center">
                      <p className="text-[9px] font-black text-purple-400 uppercase tracking-widest">Facturación total</p>
                      <p className="font-black text-purple-700 text-sm mt-1">Gs. {Math.round(eventosStats.facturacionTotal).toLocaleString('es-PY')}</p>
                      <p className="text-[9px] text-purple-400 mt-0.5">{eventosStats.pagados} eventos pagados</p>
                    </div>
                    <div className="bg-green-50 rounded-2xl px-4 py-3 text-center">
                      <p className="text-[9px] font-black text-green-500 uppercase tracking-widest">Promedio por evento</p>
                      <p className="font-black text-green-600 text-sm mt-1">Gs. {Math.round(eventosStats.promPorEvento).toLocaleString('es-PY')}</p>
                      <p className="text-[9px] text-green-400 mt-0.5">sobre eventos pagados</p>
                    </div>
                    <div className="bg-amber-50 rounded-2xl px-4 py-3 text-center">
                      <p className="text-[9px] font-black text-amber-500 uppercase tracking-widest">Señas cobradas</p>
                      <p className="font-black text-amber-600 text-sm mt-1">Gs. {Math.round(eventosStats.seniaTotal).toLocaleString('es-PY')}</p>
                      <p className="text-[9px] text-amber-400 mt-0.5">anticipo total</p>
                    </div>
                    <div className="bg-blue-50 rounded-2xl px-4 py-3 text-center">
                      <p className="text-[9px] font-black text-blue-400 uppercase tracking-widest">Pendientes de pago</p>
                      <p className="font-black text-blue-600 text-xl mt-1">{eventosStats.pendientes}</p>
                      <p className="text-[9px] text-blue-400 mt-0.5">eventos sin cobrar</p>
                    </div>
                  </div>

                  {/* Detalles secundarios */}
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div className="bg-gray-50 rounded-xl px-4 py-3 flex items-center justify-between">
                      <div>
                        <p className="text-[10px] font-black text-gray-400 uppercase tracking-widest">Con decoración</p>
                        <p className="font-black text-gray-700 mt-0.5">{eventosStats.conDecoracion} eventos</p>
                      </div>
                      <span className="text-2xl">🎨</span>
                    </div>
                    <div className="bg-gray-50 rounded-xl px-4 py-3 flex items-center justify-between">
                      <div>
                        <p className="text-[10px] font-black text-gray-400 uppercase tracking-widest">Prom. menús/evento</p>
                        <p className="font-black text-gray-700 mt-0.5">{eventosStats.promMenus.toFixed(1)} menús</p>
                      </div>
                      <span className="text-2xl">📋</span>
                    </div>
                    <div className="bg-gray-50 rounded-xl px-4 py-3 flex items-center justify-between">
                      <div>
                        <p className="text-[10px] font-black text-gray-400 uppercase tracking-widest">Método de pago top</p>
                        <p className="font-black text-gray-700 mt-0.5">{eventosStats.metodoPagoTop || '—'}</p>
                      </div>
                      <span className="text-2xl">💳</span>
                    </div>
                  </div>

                  {/* Evento más rentable + próximo */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {eventosStats.masRentable && (
                      <div className="border border-purple-100 bg-purple-50/40 rounded-xl px-4 py-3 space-y-1">
                        <p className="text-[10px] font-black text-purple-400 uppercase tracking-widest">Evento más rentable</p>
                        <p className="font-black text-gray-900">{eventosStats.masRentable.nombre}</p>
                        {eventosStats.masRentable.clienteNombre && (
                          <p className="text-xs text-gray-500">{eventosStats.masRentable.clienteNombre}</p>
                        )}
                        <p className="font-black text-purple-600">Gs. {Math.round(eventosStats.masRentable.total || 0).toLocaleString('es-PY')}</p>
                      </div>
                    )}
                    {eventosStats.proximoEvento && (
                      <div className="border border-blue-100 bg-blue-50/40 rounded-xl px-4 py-3 space-y-1">
                        <p className="text-[10px] font-black text-blue-400 uppercase tracking-widest">Próximo evento</p>
                        <p className="font-black text-gray-900">{eventosStats.proximoEvento.nombre}</p>
                        {eventosStats.proximoEvento.clienteNombre && (
                          <p className="text-xs text-gray-500">{eventosStats.proximoEvento.clienteNombre}</p>
                        )}
                        <p className="text-xs font-bold text-blue-500">
                          {eventosStats.proximoEvento.fecha}{eventosStats.proximoEvento.hora ? ` · ${eventosStats.proximoEvento.hora}` : ''}
                        </p>
                      </div>
                    )}
                  </div>

                </div>
              )}
            </div>

            {/* FILA 2: Indicador Supervivencia (izq 3col) + Ganadores + En riesgo (2col) */}
            <div className="grid grid-cols-1 lg:grid-cols-5 gap-4">

              {/* Supervivencia */}
              <div onClick={()=>setModal('supervivencia')}
                className={`lg:col-span-3 rounded-2xl border-2 p-5 space-y-4 cursor-pointer hover:shadow-md transition-all ${equilibrio?.cubierto?'border-green-200 bg-green-50/20':'border-red-200 bg-red-50/20'}`}>
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-3">
                    <div className={`w-10 h-10 rounded-xl flex items-center justify-center ${equilibrio?.cubierto?'bg-green-100 text-green-600':'bg-red-100 text-red-500'}`}>
                      {equilibrio?.cubierto?<Zap size={20}/>:<ShieldAlert size={20}/>}
                    </div>
                    <div>
                      <p className="font-black text-gray-900">Indicador de supervivencia</p>
                      <p className="text-xs text-gray-400 font-bold">Ganancia real vs costos fijos del mes</p>
                    </div>
                  </div>
                  <p className={`text-2xl font-black ${equilibrio?.cubierto?'text-green-600':'text-red-500'}`}>{pct(equilibrio?.pctCubierto??0)}</p>
                </div>
                <div className={`rounded-xl px-4 py-3 ${equilibrio?.cubierto?'bg-green-100/60':'bg-green-100/60'}`}
                  style={{background:equilibrio?.cubierto?'rgb(220 252 231 / 0.6)':'rgb(254 226 226 / 0.6)'}}>
                  <p className={`font-black text-sm ${equilibrio?.cubierto?'text-green-700':'text-red-600'}`}>
                    {equilibrio?.cubierto
                      ?`¡Cubriste los costos fijos! Gs. ${gsN(equilibrio.diferencia??0)} es utilidad neta.`
                      :`Te faltan Gs. ${gsN(equilibrio?.diferencia??0)} para cubrir los costos fijos este mes.`}
                  </p>
                </div>
                <div className="space-y-1.5">
                  <div className="h-4 bg-white rounded-full overflow-hidden border border-gray-200">
                    <motion.div initial={{width:0}} animate={{width:`${equilibrio?.pctCubierto??0}%`}} transition={{duration:1.2,ease:'easeOut'}}
                      className={`h-full rounded-full ${equilibrio?.cubierto?'bg-green-400':'bg-red-400'}`}/>
                  </div>
                  <div className="flex justify-between text-[10px] font-bold text-gray-400">
                    <span>Gs. {gsN(equilibrio?.gananciaReal??0)} ganancia real</span>
                    <span>Meta: {gs(equilibrio?.totalGastosFijos??0)}</span>
                  </div>
                </div>
                {equilibrio?.totalGastosFijos===0&&<p className="text-[10px] text-gray-400 italic text-center">Sin gastos fijos cargados. Agregá en módulo <strong>Costos</strong>.</p>}
              </div>

              {/* Ganadores + En riesgo apilados */}
              <div className="lg:col-span-2 space-y-4">
                <div onClick={()=>rentabilidad.ganadores.length&&setModal('ganadores')}
                  className="bg-white rounded-2xl border border-gray-100 shadow-sm p-4 space-y-3 cursor-pointer hover:shadow-md transition-all">
                  <div className="flex items-center gap-2">
                    <div className="w-7 h-7 bg-amber-100 rounded-lg flex items-center justify-center"><Award size={14} className="text-amber-500"/></div>
                    <p className="font-black text-gray-900 text-sm">Tus Ganadores</p>
                  </div>
                  {rentabilidad.ganadores.length===0
                    ? <p className="text-xs text-gray-400 italic text-center py-2">Sin datos</p>
                    : <div className="space-y-1.5">
                      {rentabilidad.ganadores.slice(0,2).map((p,i)=>(
                        <div key={p.nombre} className="flex items-center gap-2 p-2 bg-amber-50 rounded-xl">
                          <div className={`w-5 h-5 rounded-full flex items-center justify-center font-black text-[10px] text-white shrink-0 ${i===0?'bg-amber-400':'bg-gray-400'}`}>{i+1}</div>
                          <p className="font-black text-gray-900 text-xs flex-1 truncate">{p.nombre}</p>
                          <p className="font-black text-green-600 text-xs shrink-0">{gs(p.gananciaTotal)}</p>
                        </div>
                      ))}
                    </div>
                  }
                </div>
                <div onClick={()=>rentabilidad.enRiesgo.length&&setModal('enriesgo')}
                  className="bg-white rounded-2xl border border-gray-100 shadow-sm p-4 space-y-3 cursor-pointer hover:shadow-md transition-all">
                  <div className="flex items-center gap-2">
                    <div className="w-7 h-7 bg-red-100 rounded-lg flex items-center justify-center"><Flame size={14} className="text-red-500"/></div>
                    <p className="font-black text-gray-900 text-sm">En Riesgo</p>
                  </div>
                  {rentabilidad.enRiesgo.length===0
                    ? <div className="text-center py-2"><p className="text-xs text-gray-400">✓ Sin productos en riesgo</p></div>
                    : <div className="space-y-1.5">
                      {rentabilidad.enRiesgo.slice(0,2).map(p=>(
                        <div key={p.nombre} className="flex items-center gap-2 p-2 bg-red-50 rounded-xl">
                          <p className="font-black text-gray-900 text-xs flex-1 truncate">{p.nombre}</p>
                          <p className="font-black text-red-500 text-xs shrink-0">{pct(p.margenPct)}</p>
                        </div>
                      ))}
                    </div>
                  }
                </div>
              </div>
            </div>

            {/* FILA 3: 4 cards — Hora pico / Inflación / Facturación por mes / Mejor mes */}
            <div className="grid grid-cols-2 xl:grid-cols-4 gap-4">

              {/* Hora pico — solo horario del local (17:00–01:00) */}
              <div onClick={()=>tickets.length&&setModal('horapico')}
                className="bg-white rounded-2xl border border-gray-100 shadow-sm p-4 space-y-3 cursor-pointer hover:shadow-md transition-all">
                <div className="flex items-start justify-between gap-2">
                  <p className="text-[10px] font-black text-gray-400 uppercase tracking-widest">Hora pico</p>
                  <span className="text-[9px] text-gray-300 font-bold">17–01hs</span>
                </div>
                <div className="flex items-end gap-0.5 h-16">
                  {horaPicoLocal.map((h,i)=>{
                    const max = Math.max(...horaPicoLocal.map(x=>x.tickets), 1);
                    const isNight = h.hora>=20 && h.hora<=22;
                    const isPeak  = h.hora===0;
                    return (
                      <div key={i} className="flex-1 flex flex-col items-center justify-end">
                        <div className="w-full rounded-sm" style={{
                          height:`${Math.max(4,Math.round(h.tickets/max*56))}px`,
                          background: isPeak?'#f59e0b':isNight?'#9b6dff':'#e5e7eb'
                        }}/>
                      </div>
                    );
                  })}
                </div>
                <div className="flex gap-3 flex-wrap">
                  <div className="flex items-center gap-1"><div className="w-2 h-2 rounded-sm bg-lila"/><span className="text-[9px] text-gray-400">Noche pico</span></div>
                  <div className="flex items-center gap-1"><div className="w-2 h-2 rounded-sm bg-amber-400"/><span className="text-[9px] text-gray-400">Medianoche</span></div>
                </div>
              </div>

              {/* Inflación de insumos */}
              <div onClick={()=>inflacion.length&&setModal('inflacion')}
                className="bg-white rounded-2xl border border-gray-100 shadow-sm p-4 space-y-3 cursor-pointer hover:shadow-md transition-all">
                <p className="text-[10px] font-black text-gray-400 uppercase tracking-widest">Inflación de insumos</p>
                {inflacion.length===0
                  ? <div className="text-center py-4"><Package size={24} className="mx-auto text-gray-200 mb-1"/><p className="text-xs text-gray-400">Sin variaciones</p></div>
                  : <div className="space-y-3">
                    {inflacion.slice(0,2).map(ins=>(
                      <div key={ins.insumoId} className="space-y-1">
                        <div className="flex justify-between items-center">
                          <div><p className="font-black text-gray-900 text-sm">{ins.nombre}</p><p className="text-[10px] text-gray-400">Afecta {ins.productosAfectados.length} productos</p></div>
                          <span className="font-black text-red-500">+{ins.variacionPct}%</span>
                        </div>
                        <div className="space-y-0.5">
                          <div className="flex items-center gap-2">
                            <span className="text-[9px] text-gray-400 w-7 shrink-0">Antes</span>
                            <div className="flex-1 h-1.5 bg-gray-100 rounded-full overflow-hidden"><div className="h-full bg-gray-300 rounded-full" style={{width:`${Math.round(ins.precioAnterior/ins.precioActual*100)}%`}}/></div>
                            <span className="text-[9px] text-gray-400 shrink-0">Gs. {gsN(ins.precioAnterior)}</span>
                          </div>
                          <div className="flex items-center gap-2">
                            <span className="text-[9px] text-red-500 w-7 shrink-0">Ahora</span>
                            <div className="flex-1 h-1.5 bg-red-100 rounded-full overflow-hidden"><div className="h-full bg-red-400 rounded-full w-full"/></div>
                            <span className="text-[9px] text-red-600 font-bold shrink-0">Gs. {gsN(ins.precioActual)}</span>
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                }
              </div>

              {/* Facturación por mes */}
              <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-4 space-y-2">
                <p className="text-[10px] font-black text-gray-400 uppercase tracking-widest">Facturación por mes</p>
                {(() => {
                  const mapa:Record<string,number>={};
                  cierres.forEach(c=>{const p=(c.fecha||'').split('/');if(p.length>=3){const mk=`${p[2]}-${p[1]}`;mapa[mk]=(mapa[mk]||0)+(c.totalGeneral||0);}});
                  tickets.forEach(t=>{if(t.cerradaEn){const mk=mesKey(new Date(t.cerradaEn));mapa[mk]=(mapa[mk]||0)+(t.totalCobrado||0);}});
                  const datos=Object.entries(mapa).sort(([a],[b])=>a.localeCompare(b)).slice(-6).map(([mk,v])=>({label:nombreMesCorto(mk),Facturación:v,mk}));
                  const ticketsMks=new Set(tickets.map(t=>t.cerradaEn?mesKey(new Date(t.cerradaEn)):''));
                  if (!datos.length) return <p className="text-xs text-gray-400 italic text-center py-8">Sin datos</p>;
                  return (
                    <ResponsiveContainer width="100%" height={100}>
                      <BarChart data={datos} margin={{top:2,right:0,left:0,bottom:0}}>
                        <XAxis dataKey="label" tick={{fontSize:9,fill:'#9ca3af'}} tickLine={false} axisLine={false}/>
                        <RTooltip content={<ChartTip/>}/>
                        <Bar dataKey="Facturación" radius={[3,3,0,0]}
                          fill="#9b6dff"
                        />
                      </BarChart>
                    </ResponsiveContainer>
                  );
                })()}
              </div>

              {/* Mejor mes */}
              <div onClick={()=>mejorMes&&setModal('mejormes')}
                className="bg-white rounded-2xl border border-gray-100 shadow-sm p-4 space-y-3 cursor-pointer hover:shadow-md transition-all">
                <p className="text-[10px] font-black text-gray-400 uppercase tracking-widest">Mejor mes registrado</p>
                {mejorMes ? (
                  <>
                    <p className="text-base font-black text-lila-oscuro capitalize leading-tight">{nombreMes(mejorMes.mes)}</p>
                    <p className="text-xs text-gray-400">Mayor facturación desde dic 2025</p>
                    <div className="space-y-2 pt-1 border-t border-gray-100">
                      <div className="flex justify-between text-xs"><span className="text-gray-500">Facturación</span><span className="font-black text-gray-900">{gs(mejorMes.total)}</span></div>
                      {mejorMes.topProd&&<div className="flex justify-between text-xs"><span className="text-gray-500">Más vendido</span><span className="font-black text-gray-900 truncate ml-2 max-w-[90px]">{mejorMes.topProd.nombre}</span></div>}
                    </div>
                  </>
                ) : <p className="text-xs text-gray-400 italic text-center py-6">Sin datos suficientes</p>}
              </div>
            </div>

            {/* FILA 4: Productos con datos reales de tickets */}
            <div className="space-y-3">
              {tickets.length === 0 ? (
                <div className="bg-gray-50 border border-dashed border-gray-200 rounded-2xl p-8 text-center">
                  <p className="font-black text-gray-400">Sin productos con datos reales aún</p>
                  <p className="text-xs text-gray-300 mt-1">Aparecerán cuando se cierren mesas con el nuevo sistema</p>
                </div>
              ) : (
                <>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                    <AnimatePresence>
                      {cards.map((p,i)=>(
                        <ProductCard key={p.nombre} p={p} idx={i}
                          onClick={p.badge!=='sin_costos'?()=>{setModalProd(p);setModal('producto');}:undefined}
                        />
                      ))}
                    </AnimatePresence>
                  </div>
                  {todosProductos.length>3&&(
                    <button onClick={()=>setVerTodos(!verTodos)}
                      className="w-full flex items-center justify-center gap-2 py-2.5 border border-gray-200 rounded-xl font-black text-gray-500 hover:border-lila hover:text-lila transition-all text-sm bg-white">
                      {verTodos?<>Mostrar menos</>:<>Ver todos los {todosProductos.length} productos →</>}
                    </button>
                  )}
                </>
              )}
            </div>

            {/* ── DÍAS PICO (Mar–Dom, lunes cerrado) ───────────── */}
            <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-5 space-y-3">
              <div className="flex items-center justify-between">
                <div>
                  <p className="font-black text-gray-900">Días Pico</p>
                  <p className="text-[10px] text-gray-400 font-bold uppercase tracking-widest mt-0.5">Martes a Domingo · Lunes cerrado</p>
                </div>
              </div>
              {tickets.length === 0 ? (
                <p className="text-sm text-gray-300 italic text-center py-4">Sin datos aún — aparecerán cuando haya tickets</p>
              ) : (
                <ResponsiveContainer width="100%" height={120}>
                  <BarChart data={diasPicoData} margin={{top:4,right:4,left:0,bottom:0}}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#f0f0f0"/>
                    <XAxis dataKey="label" tick={{fontSize:12,fill:'#6b7280',fontWeight:700}} tickLine={false} axisLine={false}/>
                    <YAxis tick={{fontSize:10,fill:'#9ca3af'}} tickLine={false} axisLine={false}/>
                    <RTooltip content={<ChartTip/>}/>
                    <Bar dataKey="Tickets" fill="#9b6dff" radius={[6,6,0,0]}/>
                  </BarChart>
                </ResponsiveContainer>
              )}
              <div className="grid grid-cols-3 sm:grid-cols-6 gap-2 pt-1">
                {diasPicoData.map(d => {
                  const max = Math.max(...diasPicoData.map(x=>x.Tickets), 1);
                  const pct = Math.round(d.Tickets/max*100);
                  return (
                    <div key={d.label} className="text-center">
                      <p className="text-[10px] font-black text-gray-500">{d.label}</p>
                      <p className="font-black text-lila-oscuro text-sm">{d.Tickets}</p>
                      <p className="text-[9px] text-gray-400">{pct}% del máx</p>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* ── TABLA DE PRODUCTOS (con scroll) ─────────────── */}
            <div className="bg-white rounded-2xl border border-gray-100 shadow-sm overflow-hidden">
              <div className="px-5 py-4 border-b border-gray-100 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <p className="font-black text-gray-900">Tabla de Productos</p>
                  <p className="text-[10px] text-gray-400 font-bold uppercase tracking-widest mt-0.5">
                    {labelPeriodo} · {productoTablaData.length} productos
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <div className="relative">
                    <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400"/>
                    <input type="text" placeholder="Buscar producto..." value={busquedaTabla}
                      onChange={e=>setBusquedaTabla(e.target.value)}
                      className="pl-8 pr-7 py-2 border border-gray-200 rounded-xl text-sm font-medium focus:border-lila outline-none w-48"/>
                    {busquedaTabla && (
                      <button onClick={()=>setBusquedaTabla('')} className="absolute right-2.5 top-1/2 -translate-y-1/2 text-gray-400">
                        <X size={13}/>
                      </button>
                    )}
                  </div>
                  <button onClick={exportarTablaProductos}
                    className="flex items-center gap-1.5 px-3 py-2 bg-green-500 text-white rounded-xl font-black text-xs hover:bg-green-600 active:scale-95 transition-all">
                    <FileDown size={14}/> Excel
                  </button>
                </div>
              </div>
              {/* tabla con scroll interno */}
              <div className="overflow-x-auto">
                <div className="max-h-[400px] overflow-y-auto">
                  <table className="w-full text-sm">
                    <thead className="sticky top-0 z-10 bg-gray-50 border-b border-gray-100 shadow-sm">
                      <tr>
                        {['#','Producto','Cat.','Cant.','Precio Unit.','Costo Unit.','Total Vendido','Ganancia Real','Margen','Prom. Diario','Prom. Sem.','Prom. Mes'].map(h=>(
                          <th key={h} className="px-3 py-2.5 text-left text-[10px] font-black text-gray-400 uppercase tracking-widest whitespace-nowrap">{h}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-50">
                      {tablaFiltrada.length===0 ? (
                        <tr><td colSpan={12} className="px-4 py-12 text-center text-gray-300 italic text-sm">
                          {busquedaTabla ? 'Sin resultados para esa búsqueda' : 'Sin datos aún — aparecerán cuando se cierren mesas con el nuevo sistema'}
                        </td></tr>
                      ) : tablaFiltrada.map((p:any,i:number)=>(
                        <tr key={p.nombre} className="hover:bg-lila-suave/20 transition-colors cursor-pointer"
                          onClick={()=>{const found=rentabilidad.productos.find((rp:any)=>rp.nombre===p.nombre);if(found){setModalProd(found);setModal('producto');}}}>
                          <td className="px-3 py-2.5 text-[11px] font-black text-gray-400">{i+1}</td>
                          <td className="px-3 py-2.5 font-bold text-gray-900 max-w-[150px] truncate">{p.nombre}</td>
                          <td className="px-3 py-2.5 text-gray-400 text-xs max-w-[80px] truncate">{p.categoria||'—'}</td>
                          <td className="px-3 py-2.5 font-black text-gray-900">{p.cantidad}</td>
                          <td className="px-3 py-2.5 text-gray-600 text-xs">Gs {p.precioUnit.toLocaleString('es-PY')}</td>
                          <td className="px-3 py-2.5 text-gray-600 text-xs">Gs {p.costoUnit.toLocaleString('es-PY')}</td>
                          <td className="px-3 py-2.5 font-bold text-gray-900 text-xs">Gs {p.total.toLocaleString('es-PY')}</td>
                          <td className={`px-3 py-2.5 font-black text-xs ${p.ganancia>=0?'text-green-600':'text-red-500'}`}>Gs {p.ganancia.toLocaleString('es-PY')}</td>
                          <td className={`px-3 py-2.5 font-black text-xs ${p.margenPct>=30?'text-green-600':p.margenPct>=15?'text-amber-500':'text-red-500'}`}>{p.margenPct}%</td>
                          <td className="px-3 py-2.5 text-gray-400 text-xs">{p.promDiario}</td>
                          <td className="px-3 py-2.5 text-gray-400 text-xs">{p.promSemanal}</td>
                          <td className="px-3 py-2.5 text-gray-400 text-xs">{p.promMensual}</td>
                        </tr>
                      ))}
                    </tbody>
                    {tablaFiltrada.length>0&&(
                      <tfoot className="sticky bottom-0 bg-lila-suave border-t-2 border-lila/20">
                        <tr>
                          <td colSpan={3} className="px-3 py-2.5 font-black text-lila-oscuro text-xs uppercase tracking-widest">TOTAL</td>
                          <td className="px-3 py-2.5 font-black text-lila-oscuro text-xs">{tablaFiltrada.reduce((a:number,p:any)=>a+p.cantidad,0)}</td>
                          <td colSpan={2}/>
                          <td className="px-3 py-2.5 font-black text-lila-oscuro text-xs">Gs {tablaFiltrada.reduce((a:number,p:any)=>a+p.total,0).toLocaleString('es-PY')}</td>
                          <td className="px-3 py-2.5 font-black text-green-600 text-xs">Gs {tablaFiltrada.reduce((a:number,p:any)=>a+p.ganancia,0).toLocaleString('es-PY')}</td>
                          <td colSpan={4}/>
                        </tr>
                      </tfoot>
                    )}
                  </table>
                </div>
              </div>
            </div>

            {/* ── TOP POR CATEGORÍA ────────────────────────────── */}
            <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <p className="font-black text-gray-900">Top por Categoría</p>
                  <p className="text-[10px] text-gray-400 font-bold uppercase tracking-widest mt-0.5">
                    Seleccioná una categoría → top 3 más vendidos (o todos si hay menos)
                  </p>
                </div>
                <select value={selectedCat} onChange={e=>setSelectedCat(e.target.value)}
                  className="border border-gray-200 rounded-xl px-3 py-2 text-sm font-bold text-gray-700 focus:border-lila outline-none bg-white min-w-[200px]">
                  <option value="">Seleccionar categoría...</option>
                  {categoriasDisponibles.map(c=><option key={c} value={c}>{c}</option>)}
                </select>
              </div>

              {!selectedCat ? (
                <p className="text-sm text-gray-300 italic text-center py-6">
                  {categoriasDisponibles.length===0
                    ? 'Sin datos aún — aparecerán cuando haya tickets'
                    : 'Elegí una categoría para ver el ranking'}
                </p>
              ) : topPorCategoria.length===0 ? (
                <p className="text-sm text-gray-300 italic text-center py-6">Sin datos para esta categoría</p>
              ) : (
                <div className="space-y-3">
                  {topPorCategoria.map((p:any,i:number)=>{
                    const max = topPorCategoria[0].cantidad;
                    return (
                      <div key={p.nombre} className="flex items-center gap-3 p-3 bg-gray-50 rounded-2xl">
                        <div className={`w-8 h-8 rounded-full flex items-center justify-center font-black text-sm text-white shrink-0 ${i===0?'bg-amber-400':i===1?'bg-gray-400':'bg-orange-300'}`}>{i+1}</div>
                        <div className="flex-1 min-w-0 space-y-1">
                          <p className="font-black text-gray-900 truncate">{p.nombre}</p>
                          <div className="h-2 bg-gray-200 rounded-full overflow-hidden">
                            <div className="h-full bg-lila rounded-full" style={{width:`${Math.round(p.cantidad/max*100)}%`}}/>
                          </div>
                        </div>
                        <div className="text-right shrink-0 space-y-0.5">
                          <p className="font-black text-gray-900 text-sm">{p.cantidad} uds</p>
                          <p className={`font-black text-xs ${p.ganancia>=0?'text-green-600':'text-red-500'}`}>
                            Gs {p.ganancia.toLocaleString('es-PY')}
                          </p>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

          </motion.div>
        )}

        {/* ════════════════════════════════════════════════
            TAB: SISTEMA ANTERIOR — igual al estadisticas.js viejo
        ════════════════════════════════════════════════ */}
        {tabActive==='historial'&&(
          <motion.div key="historial" initial={{opacity:0,y:6}} animate={{opacity:1,y:0}} exit={{opacity:0}} className="space-y-6">

            <div className="bg-amber-50 border border-amber-200 rounded-2xl px-5 py-3 flex gap-3 items-center">
              <AlertTriangle size={16} className="text-amber-500 shrink-0"/>
              <p className="text-xs text-amber-700 font-medium leading-relaxed">
                Datos del sistema anterior — cierres de caja desde <strong>dic 2025</strong>. La ganancia usa el precio y costo <strong>actual</strong> de cada producto, no el del momento de la venta.
              </p>
            </div>

            {/* ── RESUMEN AÑO 2026 ── */}
            <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-5 space-y-5">
              <h2 className="font-black text-gray-900 text-lg">📅 Resumen Año 2026</h2>
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3">
                {[
                  {l:'Facturación Total',      v:gs(stats2026.totalGs)},
                  {l:'Facturación Delivery',   v:gs(stats2026.facturacionDelivery)},
                  {l:'Facturación Local',      v:gs(stats2026.facturacionLocal)},
                  {l:'Facturación Reservas',   v:gs(stats2026.facturacionReservas)},
                  {l:'Ganancia Real Total',    v:gs(stats2026.gananciaRealTotal)},
                  {l:'Ganancia Real Delivery', v:gs(stats2026.gananciaRealDelivery)},
                  {l:'Ganancia Real Local',    v:gs(stats2026.gananciaRealLocal)},
                  {l:'Ganancia Real Reservas', v:gs(stats2026.gananciaRealReservas)},
                  {l:'Unidades Vendidas',      v:stats2026.unidades.toLocaleString('es-PY')},
                  {l:'Mesas Atendidas',        v:stats2026.mesas.toLocaleString('es-PY')},
                  {l:'Pedidos Delivery',       v:stats2026.deliveryMesas.toLocaleString('es-PY')},
                  {l:'Reservas',               v:stats2026.reservaMesas.toLocaleString('es-PY')},
                ].map(k=>(
                  <div key={k.l} className="bg-white rounded-2xl border border-gray-100 shadow-sm p-4">
                    <p className="text-[10px] font-black text-gray-400 uppercase tracking-widest leading-tight">{k.l}</p>
                    <p className="text-xl font-black text-gray-900 mt-1">{k.v}</p>
                  </div>
                ))}
              </div>

              {/* Tops + Categorías */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="bg-gray-50 rounded-2xl p-4 space-y-2">
                  <p className="text-[10px] font-black text-gray-400 uppercase tracking-widest">🏆 Más vendidos</p>
                  {[
                    {l:'Global',   v:stats2026.masVendidoGlobal},
                    {l:'Local',    v:stats2026.masVendidoLocal},
                    {l:'Delivery', v:stats2026.masVendidoDelivery},
                  ].map(r=>(
                    <p key={r.l} className="text-sm text-gray-700">
                      <span className="font-black">{r.l}:</span> {r.v?.nombre?`${r.v.nombre} (${r.v.cantidad})`:'—'}
                    </p>
                  ))}
                  {stats2026.mesMasVentas?.nombre&&(
                    <p className="text-sm text-gray-700 pt-2 border-t border-gray-200">
                      <span className="font-black">Mes con más ventas:</span> {stats2026.mesMasVentas.nombre} (Gs {gsN(stats2026.mesMasVentas.cantidad)})
                    </p>
                  )}
                </div>
                <div className="bg-gray-50 rounded-2xl p-4 space-y-2">
                  <p className="text-[10px] font-black text-gray-400 uppercase tracking-widest">🍽️ Categorías</p>
                  <div className="grid grid-cols-3 gap-2 text-xs">
                    {(['Global','Local','Delivery'] as const).map(tipo=>{
                      const tops = tipo==='Global'?stats2026.topCategoriasGlobal:tipo==='Local'?stats2026.topCategoriasLocal:stats2026.topCategoriasDelivery;
                      return(
                        <div key={tipo}>
                          <p className="font-black text-gray-500 text-[10px] mb-1">{tipo}</p>
                          {Object.entries(tops||{}).map(([cat,top]:any)=>(
                            <p key={cat} className="text-gray-600 truncate"><span className="font-bold">{cat}:</span> {top?.nombre||'—'}</p>
                          ))}
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>

              {/* Gráfico por mes */}
              {graficoPorMes.length>0&&(
                <div className="space-y-2">
                  <p className="text-[10px] font-black text-gray-400 uppercase tracking-widest">Facturación por mes (año 2026)</p>
                  <ResponsiveContainer width="100%" height={160}>
                    <BarChart data={graficoPorMes} margin={{top:4,right:4,left:0,bottom:4}}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#f0f0f0"/>
                      <XAxis dataKey="label" tick={{fontSize:11,fill:'#9ca3af'}} tickLine={false} axisLine={false}/>
                      <YAxis tick={{fontSize:10,fill:'#9ca3af'}} tickFormatter={v=>v>=1000000?`${(v/1000000).toFixed(1)}M`:v>=1000?`${(v/1000).toFixed(0)}k`:String(v)}/>
                      <RTooltip content={<ChartTip/>}/>
                      <Bar dataKey="Facturación" fill="#9b6dff" radius={[6,6,0,0]}/>
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              )}
            </div>

            {/* ── TABLA AÑO con scroll ── */}
            <TablaOld
              lista={stats2026.listaProductosGlobal} busqueda={busquedaAnio} setBusqueda={setBusquedaAnio}
              titulo="📋 Productos vendidos — Año 2026"
              onExport={()=>{
                const ws=XLSX.utils.json_to_sheet(stats2026.listaProductosGlobal.map((p:any,i:number)=>({'#':i+1,'Producto':p.nombre,'Cantidad':p.cantidad,'Precio Unit (Gs)':p.precioUnit,'Costo Unit (Gs)':p.costoUnit,'Costo Total (Gs)':p.costoTotal,'Total Vendido (Gs)':p.total,'Ganancia Real (Gs)':p.ganancia,'Prom.Diario':+p.promedioDiario.toFixed(2),'Prom.Semanal':+p.promedioSemanal.toFixed(2),'Prom.Mensual':+p.promedioMensual.toFixed(2)})));
                const wb=XLSX.utils.book_new();XLSX.utils.book_append_sheet(wb,ws,'Productos');XLSX.writeFile(wb,'estadisticas_anio_2026.xlsx');
              }}
            />

            {/* ── SELECTOR DE MES ── */}
            <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-5 space-y-5">
              <div className="flex items-center justify-between gap-4 flex-wrap">
                <h2 className="font-black text-gray-900 text-lg">📅 Ver estadísticas por mes</h2>
                <select value={selectedMesOld} onChange={e=>{setSelectedMesOld(e.target.value);setSelectedDiaOld('');}}
                  className="border border-gray-200 rounded-xl px-4 py-2.5 font-bold text-gray-700 focus:border-lila outline-none bg-white">
                  <option value="">Seleccionar mes...</option>
                  {mesesDisp.map(m=><option key={m} value={m}>{m}</option>)}
                </select>
              </div>

              {!selectedMesOld&&<p className="text-gray-400 italic text-sm text-center py-6">Seleccioná un mes</p>}

              {selectedMesOld&&statsMesOld&&(
                <div className="space-y-5">
                  {/* KPIs mes */}
                  <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3">
                    {[
                      {l:'Facturación mes',         v:gs(statsMesOld.totalGs)},
                      {l:'Facturación Delivery',    v:gs(statsMesOld.facturacionDelivery)},
                      {l:'Facturación Local',       v:gs(statsMesOld.facturacionLocal)},
                      {l:'Facturación Reservas',    v:gs(statsMesOld.facturacionReservas)},
                      {l:'Ganancia Real Total',     v:gs(statsMesOld.gananciaRealTotal)},
                      {l:'Ganancia Real Delivery',  v:gs(statsMesOld.gananciaRealDelivery)},
                      {l:'Ganancia Real Local',     v:gs(statsMesOld.gananciaRealLocal)},
                      {l:'Ganancia Real Reservas',  v:gs(statsMesOld.gananciaRealReservas)},
                      {l:'Unidades vendidas',       v:statsMesOld.unidades.toLocaleString('es-PY')},
                      {l:'Mesas atendidas',         v:statsMesOld.mesas.toLocaleString('es-PY')},
                      {l:'Pedidos Delivery',        v:statsMesOld.deliveryMesas.toLocaleString('es-PY')},
                      {l:'Prom. Ganancia Diaria',   v:gs(statsMesOld.promedioGananciaDiaria)},
                      {l:'Prom. Ganancia Semanal',  v:gs(statsMesOld.promedioGananciaSemanal)},
                      {l:'Día con más ganancia',    v:statsMesOld.diaMasGanancia?.dia||'—',s:statsMesOld.diaMasGanancia?.ganancia?`Gs ${gsN(statsMesOld.diaMasGanancia.ganancia)}`:undefined},
                    ].map(k=>(
                      <div key={k.l} className="bg-white rounded-2xl border border-gray-100 shadow-sm p-4">
                        <p className="text-[10px] font-black text-gray-400 uppercase tracking-widest leading-tight">{k.l}</p>
                        <p className="text-xl font-black text-gray-900 mt-1">{k.v}</p>
                        {k.s&&<p className="text-[10px] text-gray-400">{k.s}</p>}
                      </div>
                    ))}
                  </div>

                  {/* Tops mes */}
                  <div className="bg-gray-50 rounded-2xl p-4 space-y-2">
                    <p className="text-[10px] font-black text-gray-400 uppercase tracking-widest">🏆 Más vendidos del mes</p>
                    {[
                      {l:'Global',   v:statsMesOld.masVendidoGlobal},
                      {l:'Local',    v:statsMesOld.masVendidoLocal},
                      {l:'Delivery', v:statsMesOld.masVendidoDelivery},
                    ].map(r=>(
                      <p key={r.l} className="text-sm text-gray-700">
                        <span className="font-black">{r.l}:</span> {r.v?.nombre?`${r.v.nombre} (${r.v.cantidad})`:'—'}
                      </p>
                    ))}
                  </div>

                  {/* Tabla mes con scroll */}
                  <TablaOld
                    lista={statsMesOld.listaProductosGlobal} busqueda={busquedaMes} setBusqueda={setBusquedaMes}
                    titulo={`📋 Productos vendidos — ${selectedMesOld}`}
                    onExport={()=>{
                      const ws=XLSX.utils.json_to_sheet(statsMesOld.listaProductosGlobal.map((p:any,i:number)=>({'#':i+1,'Producto':p.nombre,'Cantidad':p.cantidad,'Precio Unit (Gs)':p.precioUnit,'Costo Unit (Gs)':p.costoUnit,'Costo Total (Gs)':p.costoTotal,'Total Vendido (Gs)':p.total,'Ganancia Real (Gs)':p.ganancia,'Prom.Diario':+p.promedioDiario.toFixed(2),'Prom.Semanal':+p.promedioSemanal.toFixed(2),'Prom.Mensual':+p.promedioMensual.toFixed(2)})));
                      const wb=XLSX.utils.book_new();XLSX.utils.book_append_sheet(wb,ws,'Productos');XLSX.writeFile(wb,`estadisticas_mes_${selectedMesOld}.xlsx`);
                    }}
                  />

                  {/* ── Selector día ── */}
                  <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-5 space-y-4">
                    <div className="flex items-center justify-between gap-4 flex-wrap">
                      <p className="font-black text-gray-900">📅 Ver estadísticas por día</p>
                      <select value={selectedDiaOld} onChange={e=>setSelectedDiaOld(e.target.value)}
                        className="border border-gray-200 rounded-xl px-3 py-2 text-sm font-bold text-gray-700 focus:border-lila outline-none bg-white">
                        <option value="">Seleccionar día...</option>
                        {diasDelMesOld.map(d=><option key={d} value={d}>{d}</option>)}
                      </select>
                    </div>
                    {!selectedDiaOld&&<p className="text-gray-400 italic text-sm text-center py-4">Elegí un día</p>}
                    {selectedDiaOld&&statsDiaOld&&(
                      <div className="space-y-4">
                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                          {[
                            {l:'Mesas atendidas',   v:String(statsDiaOld.totalMesas||0)},
                            {l:'Delivery',          v:String(statsDiaOld.deliveryMesas||0)},
                            {l:'Facturación total', v:gs(statsDiaOld.totalGs||0)},
                            {l:'Fact. Delivery',    v:gs(statsDiaOld.deliveryTotalGs||0)},
                            {l:'Fact. Local',       v:gs((statsDiaOld.totalGs||0)-(statsDiaOld.deliveryTotalGs||0))},
                            {l:'Ganancia Total',    v:gs(statsDiaOld.gananciaTotal||0)},
                            {l:'Ganancia Delivery', v:gs(statsDiaOld.gananciaDelivery||0)},
                            {l:'Ganancia Local',    v:gs(statsDiaOld.gananciaLocal||0)},
                          ].map(k=>(
                            <div key={k.l} className="bg-gray-50 rounded-2xl p-3">
                              <p className="text-[10px] font-black text-gray-400 uppercase tracking-widest">{k.l}</p>
                              <p className="font-black text-gray-900 mt-1">{k.v}</p>
                            </div>
                          ))}
                        </div>
                        {statsDiaOld.productos&&Object.keys(statsDiaOld.productos).length>0&&(
                          <div className="space-y-2">
                            <p className="text-[10px] font-black text-gray-400 uppercase tracking-widest">Productos vendidos ese día</p>
                            <div className="max-h-60 overflow-y-auto space-y-1.5">
                              {Object.entries(statsDiaOld.productos).sort(([,a],[,b])=>(b as number)-(a as number)).map(([nombre,cant],i)=>{
                                const max=Math.max(...Object.values(statsDiaOld.productos) as number[]);
                                return(
                                  <div key={nombre} className="flex items-center gap-3">
                                    <span className="text-[11px] font-black text-gray-400 w-5 shrink-0">{i+1}</span>
                                    <p className="font-bold text-gray-900 text-sm w-40 shrink-0 truncate">{nombre}</p>
                                    <div className="flex-1 h-2 bg-gray-100 rounded-full overflow-hidden"><div className="h-full bg-lila rounded-full" style={{width:`${Math.round((cant as number)/max*100)}%`}}/></div>
                                    <span className="text-sm font-black text-gray-500 w-8 text-right shrink-0">{cant as number}</span>
                                  </div>
                                );
                              })}
                            </div>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
