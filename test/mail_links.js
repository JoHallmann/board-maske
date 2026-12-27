/* Mail-Adressen in Notizen (mdInline in src/board.js), ohne Browser. Aufruf: node test/mail_links.js */
"use strict";
const fs=require("fs"),path=require("path");const s=fs.readFileSync(path.join(__dirname,"..","src","board.js"),"utf8").replace(/\r/g,"");
const a=s.indexOf("  const mailA ="),b=s.indexOf("  function mdHtml(");
const kopf=s.match(/  const esc = .*\n/)[0]+s.match(/  const WIKI_RE = .*\n/)[0]+s.match(/  const KID_RE = .*\n/)[0];
const f=new Function(kopf+"const ueb=x=>x,wikiA=(n,x)=>'<w>'+x+'</w>',kidA=(n,x)=>x,kartenDa=()=>false;"+s.slice(a,b)+"return mdInline;")();
const W="mailto:eva@example.org";
const L=(u,x="✉ Mail öffnen")=>'<a class="lnk" href="'+u+'">'+x+"</a>";
const F=[["Erlaubt sind http, mailto:, sonst","Erlaubt sind http, mailto:, sonst"],["nur (mailto:) geht","nur (mailto:) geht"],
["**Antwort an "+W+"**","<b>Antwort an "+L(W)+"</b>"],["**"+W+"**","<b>"+L(W)+"</b>"],["„Schreib an "+W+"“","„Schreib an "+L(W)+"“"],["„"+W+"“","„"+L(W)+"“"],
[W+"; danach",L(W)+"; danach"],["("+W+").","("+L(W)+")."],["<"+W+">","&lt;"+L(W)+"&gt;"],["'"+W+"'","&#39;"+L(W)+"&#39;"],
[W+"?subject=Fotos&body=https://example.org/album",L(W+"?subject=Fotos&amp;body=https://example.org/album")],
["[Eva]("+W+"?subject=Termin%20(Montag)&body=Hallo%20Eva)",L(W+"?subject=Termin%20(Montag)&amp;body=Hallo%20Eva","Eva")],
[W+"?body=Bis%20bald%20(Eva)",L(W+"?body=Bis%20bald%20(Eva)")],["("+W+"?body=Bis%20(Eva))","("+L(W+"?body=Bis%20(Eva)")+")"],
["[x](javascript:alert) javascript:1 data:a@b","x javascript:1 data:a@b"],["https://example.org/?u="+W,'<a class="lnk" href="https://example.org/?u='+W+'" target="_blank" rel="noopener noreferrer">https://example.org/?u='+W+"</a>"],
[W+'"onx=1',L(W)+'&quot;onx=1'],["[Eva]("+W+") und "+W,L(W,"Eva")+" und "+L(W)],[W+"?body=Liste:%0A*%20Brot%0A*%20Milch",L(W+"?body=Liste:%0A*%20Brot%0A*%20Milch")],["~~An "+W+"~~","<s>An "+L(W)+"</s>"],["__An "+W+"__","<b>An "+L(W)+"</b>"],
["[Schreib an "+W+"](https://example.org/k)",'<a class="lnk" href="https://example.org/k" target="_blank" rel="noopener noreferrer">Schreib an '+W+"</a>"],
["https://example.org/?q=(mailto:a@b.de)",'<a class="lnk" href="https://example.org/?q=(mailto:a@b.de" target="_blank" rel="noopener noreferrer">https://example.org/?q=(mailto:a@b.de</a>)'],
["mailto:$&@x.de",L("mailto:$&amp;@x.de")]];
let bad=0;for(const [e,s2] of F){const r=f(e);if(r!==s2){bad++;console.log("FEHLT",e,"\n  ist ",r,"\n  soll",s2);}}
for(const g of ["mailto:"+")".repeat(64000)+"a","mailto:a@b"+")".repeat(64000),"[a](mailto:"+"(".repeat(64000)]){const z=Date.now();f(g);if(Date.now()-z>1500){bad++;console.log("FEHLT zu langsam",Date.now()-z,"ms");}}
console.log(bad?bad+" FEHLT":"ALLES OK ("+(F.length+3)+" Prüfungen)");process.exit(bad?1:0);
