/*CORE*/
const colS=n=>{let s="";n++;while(n){s=String.fromCharCode(65+(n-1)%26)+s;n=Math.floor((n-1)/26)}return s};
const colN=s=>s.split("").reduce((a,ch)=>a*26+ch.charCodeAt(0)-64,0)-1;
const addr=(r,c)=>colS(c)+(r+1);
function remapF(f,fn){return f.split(/("[^"]*")/).map((p,i)=>i%2?p:p.replace(/(?<![A-Za-z0-9_.])(\$?)([A-Z]{1,3})(\$?)(\d+)(?![\d(A-Za-z])/g,(m,a,c,b,r)=>{const [nc,nr]=fn(colN(c),+r,!!a,!!b);return a+colS(nc)+b+nr})).join("")}
const shiftF=(f,dr)=>remapF(f,(c,r,a,b)=>[c,b?r:Math.max(1,r+dr)]);
function delRows(g,del){const map=r=>{let n=0;del.forEach(d=>{if(d+1<=r)n++});return Math.max(1,r-n)};const o=g.filter((_,i)=>!del.has(i));o.forEach(row=>row.forEach(x=>{if(x.f)x.f=remapF(x.f,(c,r)=>[c,map(r)])}));return o}
function delCols(g,del){const map=c=>{let n=0;del.forEach(d=>{if(d<=c)n++});return Math.max(0,c-n)};const o=g.map(row=>row.filter((_,i)=>!del.has(i)));o.forEach(row=>row.forEach(x=>{if(x.f)x.f=remapF(x.f,(c,r)=>[map(c),r])}));return o}
function parseNum(s){
  let t=String(s).replace(/rp\.?/ig,"").replace(/\s/g,"");const neg=/^\(.*\)$/.test(t);t=t.replace(/[()]/g,"");let n=null;
  if(/^0\d+$/.test(t))return null;
  if(/^-?\d{1,3}(\.\d{3})+(,\d+)?$/.test(t))n=+t.replace(/\./g,"").replace(",",".");
  else if(/^-?\d{1,3}(,\d{3})+(\.\d+)?$/.test(t))n=+t.replace(/,/g,"");
  else if(/^-?\d+,\d+$/.test(t))n=+t.replace(",",".");
  else if(/^-?\d+(\.\d+)?$/.test(t))n=+t;
  return n===null?null:neg?-n:n;
}
function load(ws){
  const rg=XLSX.utils.decode_range(ws["!ref"]||"A1:A1"),g=[];
  for(let r=0;r<=rg.e.r;r++){const row=[];for(let c=0;c<=rg.e.c;c++){const x=ws[XLSX.utils.encode_cell({r,c})];row.push({v:x&&x.v!==undefined?x.v:null,f:x&&x.f?x.f:null,o:addr(r,c)})}g.push(row)}
  (ws["!merges"]||[]).forEach(m=>{const s=g[m.s.r][m.s.c];for(let r=m.s.r;r<=m.e.r;r++)for(let c=m.s.c;c<=m.e.c;c++)if(r||c)if(r!==m.s.r||c!==m.s.c)g[r][c].v=s.v});
  return g.some(r=>r.some(x=>x.v!==null||x.f))?g:[];
}
function evalAll(g){
  const memo=new Map(),stk=new Set();
  const get=(r,c)=>{const x=(g[r-1]||[])[c];if(!x)return null;if(!x.f)return x.v;const k=r+","+c;if(memo.has(k))return memo.get(k);if(stk.has(k))throw 0;stk.add(k);let v;try{v=calc(x.f)}finally{stk.delete(k)}memo.set(k,v);return v};
  const R=(c1,r1,c2,r2)=>{const o=[];for(let r=Math.min(r1,r2);r<=Math.max(r1,r2);r++)for(let c=Math.min(c1,c2);c<=Math.max(c1,c2);c++)o.push(get(r,c));return o};
  const nm=a=>a.flat(9).filter(v=>typeof v==="number");
  const F={SUM:(...a)=>nm(a).reduce((s,v)=>s+v,0),AVERAGE:(...a)=>{const n=nm(a);return n.reduce((s,v)=>s+v,0)/n.length},MIN:(...a)=>Math.min(...nm(a)),MAX:(...a)=>Math.max(...nm(a)),COUNT:(...a)=>nm(a).length,ROUND:(x,d=0)=>Math.round(x*10**d)/10**d,IF:(c,a,b)=>c?a:b,ABS:Math.abs};
  const calc=f=>{try{
    const js=f.split(/("[^"]*")/).map((p,i)=>i%2?p:p.replace(/<>/g,"!=").replace(/([^<>!=])=(?!=)/g,"$1==").replace(/\^/g,"**").replace(/&/g,'+""+').replace(/\b([A-Za-z]+)\(/g,(m,n)=>"F."+n.toUpperCase()+"(")
      .replace(/\$?([A-Z]{1,3})\$?(\d+):\$?([A-Z]{1,3})\$?(\d+)|\$?\b([A-Z]{1,3})\$?(\d+)\b(?!\()/g,(m,a,b,c,d,e,f2)=>a?`R(${colN(a)},${b},${colN(c)},${d})`:`C(${colN(e)},${f2})`)).join("");
    const v=new Function("C","R","F","return ("+js+")")((c,r)=>get(r,c),R,F);return typeof v==="number"&&!isFinite(v)?null:v}catch(e){return null}};
  g.forEach((row,r)=>row.forEach((x,c)=>{if(x.f){try{x.cv=get(r+1,c)}catch(e){x.cv=null}}}));
}
function clean(g,o){
  const L={},rec=(k,a,id)=>{(L[k]=L[k]||{a,ids:[]}).ids.push(id)};
  const str=x=>typeof x.v==="string",blank=x=>!x.f&&(x.v==null||x.v==="");
  const ne=row=>row.filter(x=>x.f||(x.v!=null&&String(x.v).trim()!=="")).length;
  let h=g.findIndex(row=>ne(row)>=2&&row.filter(x=>str(x)&&x.v.trim()).length>=2);if(h<0)h=0;
  g.forEach((row,r)=>row.forEach(x=>{
    if(!str(x))return;
    const t=x.v.replace(/\u00a0/g," ").trim().replace(/\s+/g," ");
    if(t!==x.v){rec("Spasi berlebih","Dirapikan",x.o);x.v=t}
    if(r<=h)return;
    if(t===""||/^(-+|n\/?a|null|none|#n\/a|tidak ada)$/i.test(t)){if(t!=="")rec("Penanda kosong (-, N/A)","Dijadikan sel kosong",x.o);x.v=null;return}
    const n=parseNum(t);if(n!==null){rec("Angka tersimpan sebagai teks","Diubah menjadi angka",x.o);x.v=n;return}
    if(/^[a-z]/.test(t)){rec("Huruf kecil di awal","Huruf pertama dikapitalkan",x.o);x.v=t[0].toUpperCase()+t.slice(1)}
  }));
  const br=new Set();g.forEach((row,r)=>{if(r>h&&row.every(blank))br.add(r)});
  if(br.size){br.forEach(r=>rec("Baris kosong","Dihapus","baris "+(r+1)));g=delRows(g,br)}
  const bc=new Set();for(let c=0;c<g[0].length;c++)if(g.every(row=>blank(row[c])))bc.add(c);
  if(bc.size){bc.forEach(c=>rec("Kolom kosong","Dihapus","kolom "+colS(c)));g=delCols(g,bc)}
  const TR=()=>{const s=new Set();g.forEach((row,r)=>{if(r>h){const f=row.find(x=>x.v!=null&&x.v!=="");if(f&&str(f)&&/^(sub ?total|total|jumlah|grand total)/i.test(f.v))s.add(r)}});return s};
  let T=TR();const D=()=>g.map((_,r)=>r).filter(r=>r>h&&!T.has(r)&&!g[r].every(blank));
  const cap=v=>v.charAt(0).toUpperCase()+v.slice(1).toLowerCase();
  if(o.cat)for(let c=0;c<g[0].length;c++){
    const vs=D().map(r=>g[r][c]).filter(x=>str(x)&&x.v);
    if(vs.length<4||vs.length<D().length*.7)continue;
    const G={};vs.forEach(x=>{const k=x.v.toLowerCase().replace(/[^a-z0-9]/g,"");(G[k]=G[k]||[]).push(x)});
    if(Object.keys(G).length>vs.length*.6)continue;
    Object.values(G).forEach(a=>{const cnt={};a.forEach(x=>cnt[x.v]=(cnt[x.v]||0)+1);
      const vars=Object.keys(cnt),tg=vars.find(v=>v===cap(v))||vars.sort((p,q)=>cnt[q]-cnt[p])[0];
      a.forEach(x=>{if(x.v!==tg){rec("Penulisan kategori tidak seragam","Disamakan (mis. “"+x.v+"” → “"+tg+"”)",x.o);x.v=tg}})});
  }
  const seen=new Set(),dp=new Set();
  D().forEach(r=>{const s=JSON.stringify(g[r].map(x=>x.v instanceof Date?+x.v:str(x)?x.v.toLowerCase():x.v));seen.has(s)?dp.add(r):seen.add(s)});
  if(dp.size){dp.forEach(r=>rec("Baris ganda","Dihapus (salinan kedua)",g[r][0].o));g=delRows(g,dp);T=TR()}
  for(let c=0;c<g[0].length;c++){
    const col=D().map(r=>[r,g[r][c]]),fr=col.filter(([,x])=>x.f),cn=col.filter(([,x])=>!x.f&&typeof x.v==="number");
    if(fr.length>=2&&fr.length>=cn.length)cn.forEach(([r,x])=>{
      const [sr,sx]=fr.reduce((b,y)=>Math.abs(y[0]-r)<Math.abs(b[0]-r)?y:b);
      x.note="Rumus dipulihkan (sebelumnya diketik manual: "+x.v+")";x.f=shiftF(sx.f,r-sr);x.v=null;x.flag="fx";rec("Rumus tertimpa angka manual","Rumus dipulihkan",x.o)});
  }
  evalAll(g);
  for(let c=0;c<g[0].length;c++){
    const col=D().map(r=>[r,g[r][c]]),nv=col.map(([,x])=>x.v).filter(v=>typeof v==="number");
    if(nv.length+col.filter(([,x])=>x.f).length>=2&&nv.length+col.filter(([,x])=>x.f).length>=col.length*.5){
      const mean=nv.length?Math.round(nv.reduce((a,b)=>a+b,0)/nv.length*100)/100:0;
      col.forEach(([,x])=>{if(!blank(x))return;x.flag="miss";
        if(o.miss==="flag")x.note="Data kosong — mohon dilengkapi";
        else{x.v=o.miss==="mean"?mean:0;x.note="Kosong, diisi "+(o.miss==="mean"?"rata-rata kolom":"0")+" — mohon verifikasi"}
        rec("Data hilang di kolom angka",o.miss==="flag"?"Ditandai kuning":"Diisi otomatis & ditandai",x.o)});
    }
    if(nv.length>=8){const s=[...nv].sort((a,b)=>a-b),q=p=>s[Math.floor((s.length-1)*p)],i=q(.75)-q(.25);
      col.forEach(([,x])=>{if(typeof x.v==="number"&&i>0&&(x.v>q(.75)+3*i||x.v<q(.25)-3*i)){x.flag="out";x.note="Nilai tidak biasa — mohon dicek";rec("Nilai tidak biasa (outlier)","Ditandai oranye",x.o)}})}
  }
  evalAll(g);
  T.forEach(r=>g[r].forEach((x,c)=>{
    const lo=h+1,hi=r-1;if(hi<lo||!(x.f||typeof x.v==="number"))return;
    const cl=colS(c),want=`SUM(${cl}${lo+1}:${cl}${hi+1})`;
    if(x.f){const m=x.f.match(/^SUM\(\$?[A-Z]+\$?(\d+):\$?[A-Z]+\$?(\d+)\)$/i);
      if(m&&(+m[1]!==lo+1||+m[2]!==hi+1)){x.f=want;x.flag="fx";x.note="Rentang total diperbaiki agar mencakup semua data";rec("Rumus total tidak mencakup semua data","Rentang SUM diperbaiki",x.o)}
    }else{
      let sum=0;for(let i=lo;i<=hi;i++){const y=g[i][c];sum+=y.f?(y.cv||0):(typeof y.v==="number"?y.v:0)}
      if(Math.abs(sum-x.v)>.5)rec("Total tidak sesuai jumlah data","Diganti rumus SUM",`${x.o} (tertulis ${x.v}, seharusnya ${Math.round(sum*100)/100})`);
      else rec("Total diketik manual","Diganti rumus SUM",x.o);
      x.f=want;x.v=null;x.flag="fx";x.note="Total kini memakai rumus SUM"}
  }));
  evalAll(g);
  return{g,h,T,L};
}
/*UI*/
const $=id=>document.getElementById(id),esc=s=>String(s).replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/"/g,"&quot;");
let RAW=[],SH=[],cur=0,after=true,base="laporan";
const fv=v=>v==null?"":typeof v==="number"?v.toLocaleString("id-ID",{maximumFractionDigits:2}):v instanceof Date?v.toLocaleDateString("id-ID"):v;
function run(){
  SH=RAW.map(s=>{const g=load(s.ws);if(!g.length)return null;const before=g.map(r=>r.map(x=>({...x})));return{name:s.name,before,...clean(g,{miss:$("miss").value,cat:$("cat").checked})}}).filter(Boolean);
  cur=0;show();
}
function show(){
  $("res").style.display="block";const s=SH[cur];
  const tot=Object.values(s.L).reduce((a,b)=>a+b.ids.length,0);
  $("cards").innerHTML=`<div class="cd"><b>${tot}</b>perbaikan di sheet ini</div><div class="cd"><b>${Object.keys(s.L).length}</b>jenis masalah</div><div class="cd"><b>${s.g.length}</b>baris akhir (dari ${s.before.length})</div>`;
  $("tabs").innerHTML=SH.map((x,i)=>`<button data-i="${i}" class="${i===cur?"on":""}">${esc(x.name)}</button>`).join(" ");
  $("va").className=after?"on":"";$("vb").className=after?"":"on";
  const g=after?s.g:s.before;let o="<table class='pv'>";
  g.slice(0,90).forEach((row,r)=>{o+=`<tr><th>${r+1}</th>`+row.slice(0,16).map(x=>{const v=after&&x.f?x.cv:x.v;
    return `<td class="${(after&&x.flag?"f-"+x.flag+" ":"")+(typeof v==="number"?"n ":"")+(r===s.h?"hd ":after&&s.T.has(r)?"tot ":"")}"${after&&x.note?` title="${esc(x.note)}"`:""}>${esc(fv(v))}</td>`}).join("")+"</tr>"});
  $("tb").innerHTML=o+"</table>";
  const L=Object.entries(s.L);
  $("log").innerHTML=L.length?L.map(([k,v])=>`<div class="lg">✔ <b>${v.ids.length}× ${esc(k)}</b> — ${esc(v.a)} <span class="mu">(sel asli: ${esc(v.ids.slice(0,6).join(", "))}${v.ids.length>6?", …":""})</span></div>`).join(""):"<div class='lg'>✅ Sheet ini sudah rapi, tidak ada yang perlu diubah.</div>";
}
async function build(){
  const W=new ExcelJS.Workbook(),bd={style:"thin",color:{argb:"FFD9DEDB"}},B={top:bd,left:bd,bottom:bd,right:bd};
  SH.forEach(s=>{
    const ws=W.addWorksheet(s.name.slice(0,31)),nc=s.g[0].length,w=Array(nc).fill(10);
    s.g.forEach((row,r)=>row.forEach((x,c)=>{
      const cell=ws.getCell(r+1,c+1),v=x.f?x.cv:x.v;
      cell.value=x.f?{formula:x.f,result:x.cv==null?undefined:x.cv}:x.v;
      if(r<s.h){cell.font={bold:true,size:r===0?14:11};return}
      const len=String(fv(v)).length+3;if(len>w[c])w[c]=Math.min(len,42);
      cell.border=B;
      if(r===s.h){cell.fill={type:"pattern",pattern:"solid",fgColor:{argb:"FF217346"}};cell.font={bold:true,color:{argb:"FFFFFFFF"}};cell.alignment={horizontal:"center",vertical:"middle",wrapText:true};return}
      if(r%2)cell.fill={type:"pattern",pattern:"solid",fgColor:{argb:"FFF3F6F4"}};
      if(typeof v==="number"){cell.numFmt=Number.isInteger(v)?"#,##0":"#,##0.00";cell.alignment={horizontal:"right"}}
      else if(v instanceof Date)cell.numFmt="dd mmm yyyy";
      if(s.T.has(r)){cell.font={bold:true};cell.fill={type:"pattern",pattern:"solid",fgColor:{argb:"FFE3F2EA"}};cell.border={...B,top:{style:"medium",color:{argb:"FF217346"}}}}
      if(x.flag){cell.fill={type:"pattern",pattern:"solid",fgColor:{argb:{miss:"FFFFF2CC",out:"FFFCE4D6",fx:"FFDDEBF7"}[x.flag]}};cell.note=x.note}
    }));
    ws.columns.forEach((c,i)=>c.width=w[i]);
    ws.views=[{state:"frozen",ySplit:s.h+1}];
    ws.autoFilter={from:{row:s.h+1,column:1},to:{row:s.g.length,column:nc}};
  });
  const lg=W.addWorksheet("Catatan Perbaikan");
  lg.addRow(["Sheet","Masalah","Jumlah","Contoh sel asli","Tindakan"]).font={bold:true};
  SH.forEach(s=>Object.entries(s.L).forEach(([k,v])=>lg.addRow([s.name,k,v.ids.length,v.ids.slice(0,8).join(", "),v.a])));
  [18,42,10,50,45].forEach((w,i)=>lg.getColumn(i+1).width=w);
  W.calcProperties={fullCalcOnLoad:true};
  const buf=await W.xlsx.writeBuffer(),a=document.createElement("a");
  a.href=URL.createObjectURL(new Blob([buf],{type:"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"}));a.download=base+"-rapi.xlsx";a.click();
}
async function handle(f){
  try{const wb=XLSX.read(await f.arrayBuffer(),{type:"array",cellDates:true,cellFormula:true});
    base=f.name.replace(/\.[^.]+$/,"");RAW=wb.SheetNames.map(n=>({name:n,ws:wb.Sheets[n]}));run()}
  catch(e){alert("File tidak bisa dibaca: "+e.message)}
}
function demo(){
  const n=(v,f)=>({t:"n",v,f}),aoa=[
    ["Bulan","Cabang","Pendapatan","Biaya","Laba",null,"Catatan"],
    ["Januari","Jakarta",150000000,90000000,n(60000000,"C2-D2"),null,"Dicek bos"],
    ["februari  ","jakarta ","Rp 160.000.000",95000000,n(65000000,"C3-D3")],
    [],
    ["Maret","Bandung",170000000,null,n(170000000,"C5-D5")],
    ["April","JAKARTA",165000000,100000000,65000000],
    ["April","JAKARTA",165000000,100000000,n(65000000,"C7-D7")],
    ["Mei","bandung",180000000,105000000,n(75000000,"C8-D8")],
    ["Juni","Bandung","Rp 175.000.000",100000000,n(75000000,"C9-D9")],
    [],
    ["Total",null,950000000,n(490000000,"SUM(D2:D8)"),n(440000000,"SUM(E2:E9)")]];
  base="contoh-laporan";RAW=[{name:"Laporan 2025",ws:XLSX.utils.aoa_to_sheet(aoa)}];run();
}
const dz=$("drop");dz.onclick=()=>$("file").click();$("file").onchange=e=>e.target.files[0]&&handle(e.target.files[0]);
dz.ondragover=e=>{e.preventDefault();dz.classList.add("over")};dz.ondragleave=()=>dz.classList.remove("over");
dz.ondrop=e=>{e.preventDefault();dz.classList.remove("over");e.dataTransfer.files[0]&&handle(e.dataTransfer.files[0])};
$("demo").onclick=demo;$("dl").onclick=build;
$("miss").onchange=$("cat").onchange=()=>RAW.length&&run();
$("tabs").onclick=e=>{const i=e.target.dataset.i;if(i!=null){cur=+i;show()}};
$("va").onclick=()=>{after=true;show()};$("vb").onclick=()=>{after=false;show()};
