"""The one-tap upload page behind /upload/<token>: no login, phone-first, shrinks photos before sending."""
from html import escape

_STYLE = """
:root{--red:#ae2722;--ink:#1f3b4b;--muted:#6f7b80;--line:#eadfca;--cream:#fffaf0;--green:#2f7d5b}
*{box-sizing:border-box}body{margin:0;background:var(--cream);color:var(--ink);font:16px/1.45 system-ui,-apple-system,'Segoe UI',Roboto,sans-serif}
main{max-width:520px;margin:0 auto;padding:28px 18px 40px;display:grid;gap:14px}
.mono{font:600 20px Georgia,serif;color:var(--red);letter-spacing:.06em}
h1{font-size:22px;margin:0}p{margin:0;color:var(--muted)}
.pick{position:relative;display:flex;align-items:center;justify-content:center;gap:10px;min-height:64px;border-radius:14px;font-weight:700;font-size:17px;cursor:pointer}
.pick input{position:absolute;inset:0;opacity:0;cursor:pointer}
.primary{background:var(--red);color:#fff}.secondary{background:#fff;border:1px dashed #d9b878;color:var(--red)}
ul{list-style:none;margin:0;padding:0;display:grid;gap:8px}
li{display:grid;grid-template-columns:56px 1fr;gap:10px;align-items:center;background:#fff;border:1px solid var(--line);border-radius:12px;padding:8px}
li img{width:56px;height:56px;object-fit:cover;border-radius:8px;background:#f1e8d6}
li small{display:block;color:var(--muted)}li .ok{color:var(--green);font-weight:700}li .err{color:var(--red);font-weight:700}
progress{width:100%;height:8px;accent-color:var(--green)}
.done{display:none;padding:14px;border-radius:12px;background:#e5f3ea;color:#24543f;font-weight:600}
"""

_SCRIPT = """
const list=document.getElementById('list'),done=document.getElementById('done');
async function shrink(file){
  if(['image/jpeg','image/png','image/webp'].includes(file.type)&&file.size<1.2e6)return file;
  try{const bmp=await createImageBitmap(file,{imageOrientation:'from-image'});const k=Math.min(1,2000/Math.max(bmp.width,bmp.height));
    const c=document.createElement('canvas');c.width=Math.round(bmp.width*k);c.height=Math.round(bmp.height*k);c.getContext('2d').drawImage(bmp,0,0,c.width,c.height);
    const blob=await new Promise(r=>c.toBlob(r,'image/jpeg',.82));if(!blob)return file;
    return new File([blob],file.name.replace(/\\.[^.]+$/,'')+'.jpg',{type:'image/jpeg'});}catch(e){return file;}
}
function send(file,bar){return new Promise((ok,bad)=>{const x=new XMLHttpRequest();x.open('POST',location.pathname);
  x.upload.onprogress=e=>{if(e.lengthComputable)bar.value=e.loaded/e.total};
  x.onload=()=>{if(x.status>=200&&x.status<300)ok();else{let m='Upload failed';try{m=JSON.parse(x.responseText).detail||m}catch(e){}bad(new Error(m))}};
  x.onerror=()=>bad(new Error('No connection — try again'));const f=new FormData();f.append('file',file);x.send(f);});}
async function pick(input){
  const files=[...input.files];input.value='';let good=0;
  for(const file of files){
    const li=document.createElement('li');const img=document.createElement('img');img.src=URL.createObjectURL(file);
    const info=document.createElement('div');info.innerHTML='<b></b><small>Preparing…</small>';info.querySelector('b').textContent=file.name;
    const bar=document.createElement('progress');bar.max=1;bar.value=0;info.appendChild(bar);li.append(img,info);list.prepend(li);
    try{const ready=await shrink(file);info.querySelector('small').textContent='Uploading…';await send(ready,bar);
      bar.remove();info.querySelector('small').outerHTML='<small class="ok">Saved ✓</small>';good++;}
    catch(e){bar.remove();info.querySelector('small').outerHTML='<small class="err"></small>';info.querySelector('.err').textContent=e.message;}
  }
  if(good)done.style.display='block';
}
document.querySelectorAll('input[type=file]').forEach(i=>i.addEventListener('change',()=>pick(i)));
"""


def render_upload_page(owner_name: str | None, kind: str | None) -> str:
    head = ('<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">'
            '<meta name="robots" content="noindex"><title>Upload · Sumit &amp; Puja</title><style>' + _STYLE + '</style></head><body><main>'
            '<div class="mono">S &amp; P</div>')
    if not owner_name:
        return head + '<h1>This upload link has expired</h1><p>Links work for 30 minutes. Ask Claude for a fresh one, or add the photo from the planner.</p></main></body></html>'
    name = escape(owner_name)
    noun = 'receipt' if kind == 'receipt' else 'photo'
    return (head + f'<h1>Add a {noun} for {name}</h1><p>It goes straight into the wedding planner. You can add several.</p>'
            '<label class="pick primary">📷 Take photo<input type="file" accept="image/*" capture="environment"></label>'
            '<label class="pick secondary">🖼️ Choose from gallery<input type="file" accept="image/*" multiple></label>'
            '<ul id="list"></ul><div class="done" id="done">Done — you can close this page and go back to the chat.</div>'
            '<script>' + _SCRIPT + '</script></main></body></html>')
