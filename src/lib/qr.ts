// @ts-nocheck
// Minimal QR Code encoder (byte mode, error correction L, versions 1 to 6: up to 134 bytes), ported unchanged from the
// prototype so a capture link can be shown as a QR code without any package. Checked against a real QR reader in the
// logic tests. Exposes matrix(text) -> boolean[][] (true = dark module).
const QR = (() => {
  const EXP=new Array(512),LOG=new Array(256);{let x=1;for(let i=0;i<255;i++){EXP[i]=x;LOG[x]=i;x<<=1;if(x&256)x^=0x11d}for(let i=255;i<512;i++)EXP[i]=EXP[i-255]}
  const mul=(a,b)=>a&&b?EXP[LOG[a]+LOG[b]]:0;
  const gen=n=>{let g=[1];for(let i=0;i<n;i++){const h=new Array(g.length+1).fill(0);for(let j=0;j<g.length;j++){h[j]^=g[j];h[j+1]^=mul(g[j],EXP[i])}g=h}return g};
  const ecc=(data,n)=>{const g=gen(n),r=new Array(n).fill(0);for(const b of data){const f=b^r.shift();r.push(0);for(let i=0;i<n;i++)r[i]^=mul(g[i+1],f)}return r};
  const VER={1:[19,7,1],2:[34,10,1],3:[55,15,1],4:[80,20,1],5:[108,26,1],6:[68,18,2]},ALIGN={2:18,3:22,4:26,5:30,6:34};
  function build(text){
    const bytes=[...new TextEncoder().encode(text)];let v=0;
    for(let k=1;k<=6;k++){if(4+8+8*bytes.length<=8*VER[k][0]*VER[k][2]){v=k;break}}
    if(!v)throw new Error("text too long for QR");
    const [dpb,epb,nb]=VER[v],total=dpb*nb,bits=[];const put=(val,len)=>{for(let i=len-1;i>=0;i--)bits.push((val>>i)&1)};
    put(4,4);put(bytes.length,8);bytes.forEach(b=>put(b,8));put(0,Math.min(4,total*8-bits.length));while(bits.length%8)bits.push(0);
    const cw=[];for(let i=0;i<bits.length;i+=8)cw.push(parseInt(bits.slice(i,i+8).join(""),2));
    for(let pad=0xEC;cw.length<total;pad^=0xEC^0x11)cw.push(pad);
    const blocks=[],eccs=[];for(let b=0;b<nb;b++){const d=cw.slice(b*dpb,(b+1)*dpb);blocks.push(d);eccs.push(ecc(d,epb))}
    const out=[];for(let i=0;i<dpb;i++)blocks.forEach(b=>out.push(b[i]));for(let i=0;i<epb;i++)eccs.forEach(e=>out.push(e[i]));
    const stream=[];out.forEach(c=>put2(stream,c));for(let i=0;i<(v>1?7:0);i++)stream.push(0);
    function put2(a,val){for(let i=7;i>=0;i--)a.push((val>>i)&1)}
    const size=17+4*v,M=Array.from({length:size},()=>new Array(size).fill(false)),F=Array.from({length:size},()=>new Array(size).fill(false));
    const setF=(x,y,val)=>{if(x>=0&&y>=0&&x<size&&y<size){M[y][x]=val;F[y][x]=true}};
    const finder=(cx,cy)=>{for(let dy=-4;dy<=4;dy++)for(let dx=-4;dx<=4;dx++){const d=Math.max(Math.abs(dx),Math.abs(dy));setF(cx+dx,cy+dy,d!==2&&d!==4)}};
    finder(3,3);finder(size-4,3);finder(3,size-4);
    for(let i=0;i<size;i++){if(!F[6][i])setF(i,6,i%2===0);if(!F[i][6])setF(6,i,i%2===0)}
    if(ALIGN[v]){const c=ALIGN[v];for(let dy=-2;dy<=2;dy++)for(let dx=-2;dx<=2;dx++)setF(c+dx,c+dy,Math.max(Math.abs(dx),Math.abs(dy))!==1)}
    const fmt=m=>{const data=(1<<3)|m;let r=data<<10;for(let i=14;i>=10;i--)if((r>>i)&1)r^=0x537<<(i-10);return((data<<10)|r)^0x5412};
    const drawFmt=m=>{const b=fmt(m),bit=i=>((b>>i)&1)===1;
      for(let i=0;i<=5;i++)setF(8,i,bit(i));setF(8,7,bit(6));setF(8,8,bit(7));setF(7,8,bit(8));for(let i=9;i<15;i++)setF(14-i,8,bit(i));
      for(let i=0;i<8;i++)setF(size-1-i,8,bit(i));for(let i=8;i<15;i++)setF(8,size-15+i,bit(i));setF(8,size-8,true)};
    drawFmt(0);
    let i=0;for(let right=size-1;right>=1;right-=2){if(right===6)right=5;for(let vert=0;vert<size;vert++)for(let j=0;j<2;j++){const x=right-j,up=((right+1)&2)===0,y=up?size-1-vert:vert;if(!F[y][x]&&i<stream.length){M[y][x]=stream[i]===1;i++}}}
    const MASK=[(x,y)=>(x+y)%2===0,(x,y)=>y%2===0,(x,y)=>x%3===0,(x,y)=>(x+y)%3===0,(x,y)=>(Math.floor(x/3)+Math.floor(y/2))%2===0,(x,y)=>x*y%2+x*y%3===0,(x,y)=>(x*y%2+x*y%3)%2===0,(x,y)=>((x+y)%2+x*y%3)%2===0];
    const apply=m=>{for(let y=0;y<size;y++)for(let x=0;x<size;x++)if(!F[y][x]&&MASK[m](x,y))M[y][x]=!M[y][x]};
    const penalty=()=>{let p=0;
      for(let y=0;y<size;y++){let run=1;for(let x=1;x<=size;x++){if(x<size&&M[y][x]===M[y][x-1])run++;else{if(run>=5)p+=run-2;run=1}}}
      for(let x=0;x<size;x++){let run=1;for(let y=1;y<=size;y++){if(y<size&&M[y][x]===M[y-1][x])run++;else{if(run>=5)p+=run-2;run=1}}}
      for(let y=0;y<size-1;y++)for(let x=0;x<size-1;x++){const c=M[y][x];if(c===M[y][x+1]&&c===M[y+1][x]&&c===M[y+1][x+1])p+=3}
      const pat=[1,0,1,1,1,0,1,0,0,0,0],pat2=pat.slice().reverse();
      const hit=(get)=>{for(let a=0;a<size;a++)for(let b=0;b+11<=size;b++){let m1=true,m2=true;for(let k=0;k<11;k++){const c=get(a,b+k)?1:0;if(c!==pat[k])m1=false;if(c!==pat2[k])m2=false}if(m1)p+=40;if(m2)p+=40}};
      hit((a,b)=>M[a][b]);hit((a,b)=>M[b][a]);
      let dark=0;M.forEach(r=>r.forEach(c=>{if(c)dark++}));p+=Math.floor(Math.abs(dark*20-size*size*10)/(size*size))*10;return p};
    let best=0,bp=Infinity;for(let m=0;m<8;m++){apply(m);drawFmt(m);const pn=penalty();if(pn<bp){bp=pn;best=m}apply(m)}
    apply(best);drawFmt(best);return M;
  }
  return {matrix:build,svg(text,px){const M=build(text),n=M.length,q=4;let d="";M.forEach((r,y)=>r.forEach((c,x)=>{if(c)d+=`M${x+q},${y+q}h1v1h-1z`}));
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${n+2*q} ${n+2*q}" width="${px||176}" height="${px||176}" shape-rendering="crispEdges" role="img" aria-label="QR code"><rect width="100%" height="100%" fill="#fff"/><path d="${d}" fill="#000"/></svg>`}};
})();

/** The QR code for a short text as rows of dark/light modules. Throws if the text is longer than 134 bytes. */
export function qrMatrix(text: string): boolean[][] {
  return QR.matrix(text);
}
