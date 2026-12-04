const COLS=12,ROWS=40,L=i=>String.fromCharCode(65+i);
let cells={},sel="A1",cache={},stack=[],cur=null,t0=Date.now(),editing=false,marks={},anc=null,pretty=false,warn={};
let done={};try{done=JSON.parse(localStorage.getItem("xl_done")||"{}")}catch(e){}

/* ---------- Formula engine ---------- */
const nums=a=>a.flat(9).filter(x=>typeof x==="number");
function match(v,c){
  if(typeof c==="string"){
    const m=c.match(/^(<=|>=|<>|<|>|=)?(.*)$/),op=m[1]||"=",t=m[2];
    const isN=t!==""&&!isNaN(t),a=isN?Number(v):String(v==null?"":v).toLowerCase(),b=isN?Number(t):t.toLowerCase();
    if(isN&&(v==null||v===""))return op==="<>";
    return {"=":a==b,"<>":a!=b,"<":a<b,">":a>b,"<=":a<=b,">=":a>=b}[op];
  }
  return v==c;
}
const F={
  SUM:(...a)=>nums(a).reduce((s,x)=>s+x,0),
  AVERAGE:(...a)=>{const n=nums(a);return n.length?n.reduce((s,x)=>s+x,0)/n.length:1/0},
  MIN:(...a)=>{const n=nums(a);return n.length?Math.min(...n):0},
  MAX:(...a)=>{const n=nums(a);return n.length?Math.max(...n):0},
  MEDIAN:(...a)=>{const n=nums(a).sort((x,y)=>x-y),m=n.length>>1;return n.length%2?n[m]:(n[m-1]+n[m])/2},
  COUNT:(...a)=>nums(a).length,
  COUNTA:(...a)=>a.flat(9).filter(x=>x!==null&&x!=="").length,
  IF:(c,a,b)=>c?a:(b===undefined?false:b),
  AND:(...a)=>a.flat(9).every(Boolean),OR:(...a)=>a.flat(9).some(Boolean),NOT:x=>!x,
  ROUND:(x,d=0)=>{const p=10**d;return Math.round(x*p)/p},
  ABS:Math.abs,SQRT:Math.sqrt,INT:Math.floor,POWER:Math.pow,MOD:(a,b)=>((a%b)+b)%b,
  UPPER:s=>String(s).toUpperCase(),LOWER:s=>String(s).toLowerCase(),LEN:s=>String(s).length,
  LEFT:(s,n=1)=>String(s).slice(0,n),RIGHT:(s,n=1)=>String(s).slice(-n),
  CONCAT:(...a)=>a.flat(9).join(""),
  COUNTIF:(r,c)=>r.filter(v=>match(v,c)).length,
  SUMIF:(r,c,s=r)=>r.reduce((t,v,i)=>match(v,c)&&typeof s[i]==="number"?t+s[i]:t,0),
  AVERAGEIF:(r,c,s=r)=>{const x=r.map((v,i)=>match(v,c)?s[i]:null).filter(v=>typeof v==="number");return x.length?x.reduce((a,b)=>a+b,0)/x.length:1/0},
  VLOOKUP:(v,t,i,ex=true)=>{
    const w=t.w,n=t.length/w;let hit=-1;
    for(let r=0;r<n;r++){
      const k=t[r*w];
      if(ex===false||ex===0){if(String(k).toLowerCase()==String(v).toLowerCase()){hit=r;break}}
      else if(k!==null&&k<=v)hit=r;
    }
    return hit<0?"#N/A":t[hit*w+i-1];
  }
};
Object.assign(F,{
  INDEX:(r,n,c)=>r.w>1&&c?r[(n-1)*r.w+c-1]:r[n-1],
  MATCH:(v,r,t=1)=>{let h=-1;r.forEach((k,i)=>{if(t===0||t===false){if(h<0&&String(k).toLowerCase()==String(v).toLowerCase())h=i}else if(k!==null&&k<=v)h=i});return h<0?"#N/A":h+1},
  LARGE:(r,k)=>nums([r]).sort((a,b)=>b-a)[k-1],SMALL:(r,k)=>nums([r]).sort((a,b)=>a-b)[k-1],
  IFERROR:(a,b)=>typeof a==="string"&&a[0]==="#"?b:a,
  TRIM:s=>String(s).trim().replace(/\s+/g," "),ISBLANK:x=>x===null,ISNUMBER:x=>typeof x==="number",
  COUNTBLANK:(...a)=>a.flat(9).filter(x=>x===null).length
});
const parse=r=>[r.charCodeAt(0)-65,parseInt(r.slice(1))];
function val(ref){
  if(stack.includes(ref))throw"CIRC";
  const raw=cells[ref];
  if(raw==null||raw==="")return null;
  if(raw[0]==="="){
    if(cache[ref]!==undefined)return cache[ref];
    stack.push(ref);let r;
    try{r=calc(raw.slice(1))}finally{stack.pop()}
    return cache[ref]=r;
  }
  if(raw.trim()!==""&&!isNaN(raw))return parseFloat(raw);
  return raw;
}
const C=r=>val(r.replace(/\$/g,""));
function R(a,b){
  const [c1,r1]=parse(a),[c2,r2]=parse(b),o=[];
  for(let r=Math.min(r1,r2);r<=Math.max(r1,r2);r++)for(let c=Math.min(c1,c2);c<=Math.max(c1,c2);c++)o.push(val(L(c)+r));
  o.w=Math.abs(c2-c1)+1;return o;
}
function translate(src){
  return src.split(/("[^"]*")/).map((p,i)=>{
    if(i%2)return p;
    return p.replace(/<>/g,"!=").replace(/([^<>!=])=(?!=)/g,"$1==").replace(/\^/g,"**").replace(/&/g,'+""+')
      .replace(/\bTRUE\b/gi,"true").replace(/\bFALSE\b/gi,"false")
      .replace(/\b([A-Za-z]+)\(/g,(m,f)=>"F."+f.toUpperCase()+"(")
      .replace(/(\$?[A-Za-z]\$?\d+):(\$?[A-Za-z]\$?\d+)|(\$?[A-Za-z]\$?\d+)\b(?!\()/g,(m,a,b,c)=>
        a?`R("${a.replace(/\$/g,"").toUpperCase()}","${b.replace(/\$/g,"").toUpperCase()}")`:`C("${c.replace(/\$/g,"").toUpperCase()}")`)
      .replace(/;/g,",");
  }).join("");
}
function calc(src){
  try{
    let r=new Function("C","R","F","return ("+translate(src)+")")(C,R,F);
    if(Array.isArray(r))r=r[0];
    if(typeof r==="number"){if(isNaN(r))return"#VALUE!";if(!isFinite(r))return"#DIV/0!"}
    return r==null?0:r;
  }catch(e){
    if(e==="CIRC")return"#CIRC!";
    if(e instanceof SyntaxError)return"#ERROR!";
    return"#NAME?";
  }
}
const fmt=v=>v===null||v===undefined?"":typeof v==="number"?String(+v.toFixed(6)):v===true?"TRUE":v===false?"FALSE":String(v);

/* ---------- Grid ---------- */
const tb=document.getElementById("tb"),fb=document.getElementById("fb"),nm=document.getElementById("nm");
(function build(){
  let h="<tr><th class='r'></th>";
  for(let c=0;c<COLS;c++)h+=`<th>${L(c)}</th>`;
  h+="</tr>";
  for(let r=1;r<=ROWS;r++){
    h+=`<tr><th class="r">${r}</th>`;
    for(let c=0;c<COLS;c++)h+=`<td id="${L(c)+r}" data-r="${L(c)+r}"></td>`;
    h+="</tr>";
  }
  tb.innerHTML=h;
})();
function rng(){const [c,r]=parse(sel),[a,b]=anc?parse(anc):[c,r];return[Math.min(a,c),Math.min(b,r),Math.max(a,c),Math.max(b,r)]}
function render(){
    cache={};stack=[];
  const lay=null,g=rng(),multi=g[0]!=g[2]||g[1]!=g[3];
  for(let r=1;r<=ROWS;r++)for(let c=0;c<COLS;c++){
    const id=L(c)+r,td=document.getElementById(id);let v;
    try{v=val(id)}catch(e){v="#CIRC!"}
    td.textContent=fmt(v);
    td.className=(typeof v==="number"?"n ":"")+(typeof v==="string"&&v[0]==="#"?"e ":"")+
      (lay?(r===lay.h?"hd ":lay.t.has(r)?"tot ":r>lay.h&&r%2?"zb ":""):"")+
      (multi&&c>=g[0]&&c<=g[2]&&r>=g[1]&&r<=g[3]?"rg ":"")+(id===sel?"sel ":"")+(marks[id]||"")+(warn[id]?"warn ":"");
  }
  nm.value=sel;
}
function select(r,ext){
  anc=ext?(anc||sel):null;sel=r;fb.value=cells[r]||"";editing=false;render();
  document.getElementById(r).scrollIntoView({block:"nearest",inline:"nearest"});
}
function commit(){
  if(!editing)return;editing=false;
  const v=fb.value;if(v==="")delete cells[sel];else cells[sel]=v;
  marks={};render();
}
function move(dc,dr,ext){
  const [c,r]=parse(sel);
  select(L(Math.max(0,Math.min(COLS-1,c+dc)))+Math.max(1,Math.min(ROWS,r+dr)),ext);
}
tb.addEventListener("mousedown",e=>{
  const td=e.target.closest("td");if(!td)return;
  if(document.activeElement===fb&&/^=.*[=+\-*\/(,;:^&<>]$/.test(fb.value)){
    e.preventDefault();fb.value+=td.dataset.r;editing=true;return;
  }
  commit();select(td.dataset.r,e.shiftKey);
});
tb.addEventListener("dblclick",()=>{fb.focus()});
fb.addEventListener("input",()=>editing=true);
fb.addEventListener("blur",commit);
fb.addEventListener("keydown",e=>{
  if(e.key==="Enter"){e.preventDefault();commit();fb.blur();move(0,1)}
  else if(e.key==="Tab"){e.preventDefault();commit();fb.blur();move(1,0)}
  else if(e.key==="Escape"){editing=false;fb.value=cells[sel]||"";fb.blur()}
});
document.addEventListener("keydown",e=>{
  if((e.ctrlKey||e.metaKey)&&/^[dr]$/i.test(e.key)&&document.activeElement!==fb){e.preventDefault();fillRange(e.key.toLowerCase());return}
  if(document.activeElement===fb||e.ctrlKey||e.metaKey||e.altKey)return;
  const k=e.key,m={ArrowUp:[0,-1],ArrowDown:[0,1],ArrowLeft:[-1,0],ArrowRight:[1,0],Enter:[0,1],Tab:[1,0]};
  if(m[k]){e.preventDefault();move(...m[k],e.shiftKey&&k.startsWith("Arrow"))}
  else if(k==="Delete"||k==="Backspace"){const g=rng();for(let c=g[0];c<=g[2];c++)for(let r=g[1];r<=g[3];r++)delete cells[L(c)+r];fb.value="";marks={};render()}
  else if(k==="F2"){e.preventDefault();fb.focus()}
  else if(k.length===1&&document.activeElement.tagName!=="BUTTON"){e.preventDefault();fb.focus();fb.value=k;editing=true}
});

/* ---------- Cleaning */
const isF=r=>r&&r[0]==="=",rowsUsed=()=>{const o=new Set();for(const k in cells)if(cells[k]!=="")o.add(parseInt(k.slice(1)));return o};
const rowFirst=r=>{for(let c=0;c<COLS;c++){const v=cells[L(c)+r];if(v)return String(v)}return""};
function remap(f,fn){return f.split(/("[^"]*")/).map((p,i)=>i%2?p:p.replace(/(?<![A-Za-z])(\$?)([A-Z])(\$?)(\d+)\b(?!\()/g,(m,a,c,b,r)=>{const [nc,nr]=fn(c.charCodeAt(0)-65,+r,!!a,!!b);return a+L(nc)+b+nr})).join("")}
const shift=(f,dc,dr)=>remap(f,(c,r,ac,ar)=>[ac?c:Math.max(0,c+dc),ar?r:Math.max(1,r+dr)]);
function toGrid(){const g=[];for(let r=1;r<=ROWS;r++){g.push([]);for(let c=0;c<COLS;c++)g[r-1].push(cells[L(c)+r]||"")}return g}
function fromGrid(g){cells={};g.forEach((row,i)=>row.forEach((v,j)=>{if(v!=="")cells[L(j)+(i+1)]=String(v)}))}
function delRows(del){
  const keep=toGrid().filter((_,i)=>!del.has(i+1)),map=r=>{let n=0;for(const d of del)if(d<=r)n++;return Math.max(1,r-n)};
  fromGrid(keep);for(const k in cells)if(isF(cells[k]))cells[k]=remap(cells[k],(c,r)=>[c,map(r)]);
}
function delCols(del){
  const g=toGrid().map(r=>r.filter((_,i)=>!del.has(i)));g.forEach(r=>{while(r.length<COLS)r.push("")});
  const map=c=>{let n=0;for(const d of del)if(d<=c)n++;return Math.max(0,c-n)};
  fromGrid(g);for(const k in cells)if(isF(cells[k]))cells[k]=remap(cells[k],(c,r)=>[map(c),r]);
}
function fillRange(dir){
  let [a,b,c,d]=rng();const one=a==c&&b==d;
  if(one){dir==="d"?b--:a--}
  if(a<0||b<1)return;
  const put=(id,s,dc,dr)=>{if(s==null||s==="")delete cells[id];else cells[id]=isF(s)?shift(s,dc,dr):s};
  if(dir==="d"){for(let x=a;x<=c;x++)for(let y=b+1;y<=d;y++)put(L(x)+y,cells[L(x)+b],0,y-b)}
  else{for(let y=b;y<=d;y++)for(let x=a+1;x<=c;x++)put(L(x)+y,cells[L(a)+y],x-a,0)}
  marks={};if(one)move(dir==="d"?0:1,dir==="d"?1:0);else render();
}
function pasteText(t,start){
  const [c0,r0]=parse(start||sel);
  t.replace(/\r/g,"").replace(/\n+$/,"").split("\n").forEach((line,i)=>line.split("\t").forEach((v,j)=>{
    if(c0+j<COLS&&r0+i<=ROWS){const id=L(c0+j)+(r0+i);v===""?delete cells[id]:cells[id]=v}}));
  marks={};render();
}
/* ---------- Wiring */
document.addEventListener("paste",e=>{
  if(document.activeElement===fb||document.activeElement.tagName==="TEXTAREA")return;
  const t=e.clipboardData.getData("text");if(t){e.preventDefault();pasteText(t)}
});

/* ---------- Challenges ---------- */
const fill=(o,start,rows)=>{const [c,r]=parse(start);rows.forEach((row,i)=>row.forEach((v,j)=>o[L(c+j)+(r+i)]=String(v)));return o};
const CH=[
{id:"free",t:"Lembar Bebas",lv:"Latihan",d:"Kanvas kosong untuk bereksperimen dengan rumus apa pun.",data:{},targets:[],sol:""},
{id:"sum",t:"1. SUM — Total penjualan",lv:"Mudah",d:"Hitung total penjualan harian di <code>A2:A6</code> dan tulis hasilnya di sel <code>C2</code> memakai rumus.",
 data:fill({},"A1",[["Penjualan"],[120],[85],[200],[150],[95]]),targets:[["C2",650]],sol:"C2: =SUM(A2:A6)"},
{id:"stat",t:"2. AVERAGE, MAX, MIN",lv:"Mudah",d:"Isi <code>C2</code> dengan rata-rata, <code>C3</code> nilai tertinggi, dan <code>C4</code> nilai terendah dari <code>A2:A6</code>.",
 data:fill(fill({},"A1",[["Nilai"],[80],[70],[90],[60],[100]]),"B2",[["Rata-rata"],["Tertinggi"],["Terendah"]]),
 targets:[["C2",80],["C3",100],["C4",60]],sol:"C2: =AVERAGE(A2:A6)   C3: =MAX(A2:A6)   C4: =MIN(A2:A6)"},
{id:"if",t:"3. IF — Lulus atau Remedial",lv:"Sedang",d:"Di <code>C2:C6</code>, tampilkan <code>Lulus</code> jika nilai ≥ 75, selain itu <code>Remedial</code>. Isi C2, lalu pilih C2:C6 (Shift+panah) dan tekan <b>Ctrl+D</b> untuk menyalin rumus ke bawah.",
 data:fill({},"A1",[["Siswa","Nilai","Status"],["Ani",80],["Budi",70],["Citra",75],["Dedi",60],["Eka",90]]),
 targets:[["C2","Lulus"],["C3","Remedial"],["C4","Lulus"],["C5","Remedial"],["C6","Lulus"]],sol:'C2: =IF(B2>=75,"Lulus","Remedial")  (lalu C3 … C6 dengan B3 … B6)'},
{id:"countif",t:"4. COUNTIF + referensi absolut",lv:"Sedang",d:"Hitung berapa kali buah di <code>B2:B4</code> muncul pada daftar <code>A2:A9</code>. Tulis hasilnya di <code>C2:C4</code>. Gunakan <code>$</code> agar rentang tidak bergeser.",
 data:fill(fill({},"A1",[["Buah"],["Apel"],["Jeruk"],["Apel"],["Mangga"],["Jeruk"],["Apel"],["Pisang"],["Mangga"]]),"B1",[["Cari","Jumlah"],["Apel"],["Jeruk"],["Mangga"]]),
 targets:[["C2",3],["C3",2],["C4",2]],sol:"C2: =COUNTIF($A$2:$A$9,B2)  (lalu C3, C4)"},
{id:"sumif",t:"5. SUMIF — Total per kategori",lv:"Sedang",d:"Hitung total penjualan per kategori. Hasil di <code>E2:E4</code> berdasarkan kategori di <code>D2:D4</code>.",
 data:fill(fill({},"A1",[["Kategori","Penjualan"],["Makanan",50],["Minuman",30],["Makanan",70],["Elektronik",200],["Minuman",20],["Makanan",40]]),"D1",[["Kategori","Total"],["Makanan"],["Minuman"],["Elektronik"]]),
 targets:[["E2",160],["E3",50],["E4",200]],sol:"E2: =SUMIF($A$2:$A$7,D2,$B$2:$B$7)  (lalu E3, E4)"},
{id:"vlookup",t:"6. VLOOKUP",lv:"Sulit",d:"Cari data dari tabel <code>A1:C5</code>. Di <code>F2</code> ambil <b>Harga</b> untuk kode di E2; di <code>F3</code> ambil <b>Produk</b> untuk kode di E3.",
 data:fill(fill({},"A1",[["Kode","Produk","Harga"],["P001","Pensil",2000],["P002","Buku",8000],["P003","Pulpen",5000],["P004","Penggaris",3500]]),"E1",[["Kode","Hasil"],["P003"],["P001"]]),
 targets:[["F2",5000],["F3","Pensil"]],sol:"F2: =VLOOKUP(E2,$A$2:$C$5,3,FALSE)   F3: =VLOOKUP(E3,$A$2:$C$5,2,FALSE)"},
{id:"final",t:"7. Final — Invoice lengkap",lv:"Kompetisi",d:"<code>D</code> = Harga × Qty. <code>E</code> = diskon 10% dari subtotal jika subtotal ≥ 100.000, selain itu 0. Di <code>E7</code> hitung Total Bayar = total subtotal − total diskon.",
 data:fill(fill({},"A1",[["Barang","Harga","Qty","Subtotal","Diskon"],["Stand",150000,1],["Mouse",80000,2],["Keyboard",250000,1],["Kabel",15000,5]]),"A7",[["Total Bayar"]]),
 targets:[["D2",150000],["D3",160000],["D4",250000],["D5",75000],["E2",15000],["E3",16000],["E4",25000],["E5",0],["E7",579000]],
 sol:"D2: =B2*C2   E2: =IF(D2>=100000,D2*0.1,0)   E7: =SUM(D2:D5)-SUM(E2:E5)"},
{id:"mult",t:"8. Teka-teki: Tabel Perkalian 1 Rumus",lv:"Teka-teki",d:"Isi <code>B2:F6</code> sehingga tiap sel = angka baris × angka kolom, memakai <b>satu pola rumus yang sama</b>. Petunjuk: referensi campuran <code>$A2</code> dan <code>B$1</code>. Tulis di B2, pilih B2:B6 lalu <b>Ctrl+D</b>, kemudian pilih B2:F6 lalu <b>Ctrl+R</b>.",
 data:fill({},"A1",[["×",1,2,3,4,5],[1],[2],[3],[4],[5]]),targets:(()=>{const t=[];for(let r=1;r<=5;r++)for(let c=1;c<=5;c++)t.push([L(c)+(r+1),r*c]);return t})(),sol:"B2: =$A2*B$1 → isi ke bawah (Ctrl+D) lalu ke kanan (Ctrl+R)"},
{id:"collatz",t:"9. Teka-teki: Misteri Collatz",lv:"Teka-teki",d:"Mulai dari <code>A1 = 27</code>. Jika angka genap, bagi 2; jika ganjil, kali 3 lalu tambah 1. Buat <b>satu rumus</b> di <code>A2</code>, isi sampai <code>A13</code>, dan saksikan angka kecil ini melonjak liar sebelum akhirnya jatuh ke 1!",
 data:{A1:"27"},targets:(()=>{const t=[];let n=27;for(let r=2;r<=13;r++){n=n%2?3*n+1:n/2;t.push(["A"+r,n])}return t})(),sol:"A2: =IF(MOD(A1,2)=0,A1/2,3*A1+1) → pilih A2:A13, Ctrl+D"},
{id:"detective",t:"10. Teka-teki: Detektif Brankas",lv:"Teka-teki",d:"Brankas dibuka malam hari. Tabel berisi jam keluar tiap karyawan. Cari: <code>E2</code> nama yang pulang <b>paling larut</b>, <code>E3</code> jumlah orang pulang <b>setelah jam 20</b>, <code>E4</code> nama yang pulang <b>paling larut kedua</b>. Petunjuk: INDEX, MATCH, MAX, LARGE.",
 data:fill(fill({},"A1",[["Karyawan","Jam Keluar"],["Andi",17.5],["Budi",21],["Citra",18.25],["Dodi",23.5],["Eka",19],["Farah",22.75],["Gita",20.5],["Hadi",16]]),"D2",[["Pelaku"],["Jumlah >20"],["Tersangka 2"]]),
 targets:[["E2","Dodi"],["E3",4],["E4","Farah"]],sol:'E2: =INDEX(A2:A9,MATCH(MAX(B2:B9),B2:B9,0))   E3: =COUNTIF(B2:B9,">20")   E4: =INDEX(A2:A9,MATCH(LARGE(B2:B9,2),B2:B9,0))'},
{id:"code",t:"11. Teka-teki: Kode Rahasia",lv:"Teka-teki",d:"Buat kode di <code>B2:B5</code>: 3 huruf pertama nama (KAPITAL) disambung jumlah huruf nama. Contoh: Fedro → <code>FED5</code>. Gabungkan teks dengan <code>&amp;</code>.",
 data:fill({},"A1",[["Nama","Kode"],["Fedro"],["Sakura"],["Naga"],["Wuhan"]]),targets:[["B2","FED5"],["B3","SAK6"],["B4","NAG4"],["B5","WUH5"]],sol:"B2: =UPPER(LEFT(A2,3))&LEN(A2)"},
{id:"tax",t:"12. Teka-teki: Pajak Progresif",lv:"Kompetisi",d:"Penghasilan (juta) di <code>A2:A5</code>. Tarif: 5% untuk 50 juta pertama, 15% untuk bagian di atas 50 s/d 250, 25% untuk bagian di atas 250. Hitung pajak (juta) di <code>B2:B5</code> dengan IF bersarang.",
 data:fill({},"A1",[["Penghasilan","Pajak"],[40],[100],[300],[500]]),targets:[["B2",2],["B3",10],["B4",45],["B5",95]],sol:"B2: =IF(A2<=50,A2*0.05,IF(A2<=250,2.5+(A2-50)*0.15,32.5+(A2-250)*0.25))"}
];

const info=document.getElementById("info"),list=document.getElementById("list");
function renderList(){
  list.innerHTML=CH.map((c,i)=>`<button class="lv ${c===cur?"on":""}" data-i="${i}">${done[c.id]?"✅":"⬜"} <span>${c.t}</span></button>`).join("");
}
list.addEventListener("click",e=>{const b=e.target.closest("button");if(b)load(CH[b.dataset.i])});
function load(c){
  cur=c;cells={...c.data};marks={};t0=Date.now();
  info.innerHTML=`<h2>${c.lv}</h2><h3>${c.t.replace(/^\d+\.\s*/,"")}</h3><p>${c.d}</p>`+
   (c.targets.length?`<div class="row"><button class="pri" id="chk">Periksa jawaban</button><button id="hint">Lihat kunci</button><button id="rst">Ulang</button><span id="timer">⏱ 0 dtk</span></div><div id="res"></div>`
   :`<div class="row"><button id="rst">Ulang / kosongkan</button></div>`);
  const r=document.getElementById("rst");r.onclick=()=>load(c);
  if(c.targets.length){
    document.getElementById("chk").onclick=check;
    document.getElementById("hint").onclick=()=>{document.getElementById("res").innerHTML=`<div><code>${c.sol.replace(/&/g,"&amp;").replace(/</g,"&lt;")}</code></div>`};
  }
  renderList();select("A1");
}
function check(){
  cache={};stack=[];let ok=0,out="";marks={};
  cur.targets.forEach(([ref,exp])=>{
    let v;try{v=val(ref)}catch(e){v="#CIRC!"}
    const raw=cells[ref]||"",usesF=/^=.*[A-Za-z]/.test(raw);
    const good=usesF&&(typeof exp==="number"?typeof v==="number"&&Math.abs(v-exp)<0.01:String(v).toLowerCase()===String(exp).toLowerCase());
    marks[ref]=good?"ok":"bad";if(good)ok++;
    out+=`<div>${good?"✓":"✗"} <b>${ref}</b>: ${good?"benar":!usesF?"gunakan rumus (diawali =)":`hasil ${fmt(v)||"kosong"}, seharusnya ${exp}`}</div>`;
  });
  const sec=Math.round((Date.now()-t0)/1000);
  if(ok===cur.targets.length){
    done[cur.id]=1;try{localStorage.setItem("xl_done",JSON.stringify(done))}catch(e){}
    out=`<div><b>🎉 Semua benar! Selesai dalam ${sec} detik.</b></div>`+out;renderList();
  }else out=`<div><b>${ok}/${cur.targets.length} benar</b></div>`+out;
  document.getElementById("res").innerHTML=out;render();
}
setInterval(()=>{const t=document.getElementById("timer");if(t)t.textContent="⏱ "+Math.round((Date.now()-t0)/1000)+" dtk"},1000);

document.getElementById("fn").innerHTML=Object.keys(F).map(k=>`<span><code>${k}</code></span>`).join("");
document.getElementById("th").onclick=()=>{
  const d=document.documentElement,dark=getComputedStyle(d).getPropertyValue("--bg").trim()==="#121614";
  d.dataset.theme=dark?"light":"dark";
};
load(CH[2]);
