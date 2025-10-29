(() => {
  const contentEl = document.getElementById('content');
  const statusEl = document.getElementById('status');
  const searchInput = document.getElementById('search-input');
  const highlightBtn = document.getElementById('highlight-btn');
  const clearBtn = document.getElementById('clear-btn');
  const closeBtn = document.getElementById('close-btn');
  const matchCountEl = document.getElementById('match-count');
  const container = document.getElementById('panel-container');
  const spacer = document.getElementById('spacer');

  let port=null, tabId=null, rafScheduled=false, suppressUntil=0;

  // ------------------ RENDER ------------------
  function escapeHtml(s){ return s.replace(/[&<>"']/g,m=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[m])); }

  function renderSnapshot(snapshot){
    contentEl.innerHTML='';
    if(!snapshot){ statusEl.textContent='No content extracted'; return; }
    statusEl.textContent=`Snapshot of ${snapshot.url}`;

    snapshot.sections.forEach(sec=>{
      const secEl=document.createElement('section'); secEl.className='mirror-section';
      if(sec.title){ const h=document.createElement('h2'); h.textContent=sec.title; secEl.appendChild(h);}
      sec.paragraphs.forEach(p=>{
        const pEl=document.createElement('div'); pEl.className='mirror-paragraph'; pEl.innerHTML=escapeHtml(p);
        secEl.appendChild(pEl);
      });
      contentEl.appendChild(secEl);
    });

    snapshot.frames?.forEach(f=>{
      const fWrap=document.createElement('div'); fWrap.className='mirror-section';
      const title=document.createElement('h2'); title.textContent=`Iframe: ${f.src||(f.iframeId||'(same-origin)')}`; fWrap.appendChild(title);
      if(f.sections.length===0){ const note=document.createElement('div'); note.textContent='[iframe content unavailable]'; fWrap.appendChild(note);}
      else{ f.sections.forEach(sec=>sec.paragraphs.forEach(p=>{
        const pEl=document.createElement('div'); pEl.className='mirror-paragraph'; pEl.innerHTML=escapeHtml(p); fWrap.appendChild(pEl);
      }));}
      contentEl.appendChild(fWrap);
    });
  }

  // ------------------ HIGHLIGHT ------------------
  function highlightWord(term){
    if(!term) return;
    const regex=new RegExp(`(${term})`,'gi'); let matches=0;
    contentEl.querySelectorAll('.mirror-paragraph').forEach(p=>{
      const text=p.textContent||''; if(!text||!regex.test(text)) return;
      p.innerHTML=escapeHtml(text).replace(regex,'<mark class="highlight">$1</mark>');
      matches += (text.match(regex)||[]).length;
    });
    matchCountEl.textContent=`${matches} match${matches!==1?'es':''}`;
  }

  function clearHighlights(){
    contentEl.querySelectorAll('.mirror-paragraph').forEach(p=>{
      p.innerHTML=escapeHtml(p.textContent||'');
    });
    matchCountEl.textContent='';
  }

  highlightBtn.addEventListener('click',()=>highlightWord(searchInput.value.trim()));
  clearBtn.addEventListener('click',clearHighlights);
  closeBtn.addEventListener('click',()=>alert('Close the side panel using the browser UI.'));

  // ------------------ PANEL SCROLL ------------------
  function connectPortAndInit(){
    try{
      port=chrome.runtime.connect({name:'panel'});
      port.onDisconnect.addListener(()=>{ port=null; setTimeout(connectPortAndInit,500); });
      port.onMessage.addListener(onMessageFromBackground);

      chrome.tabs.query({active:true,currentWindow:true}).then(tabs=>{
        if(tabs && tabs[0]?.id!=null){ tabId=tabs[0].id; try{ port.postMessage({type:'panel_init',tabId}); }catch(e){} }
      }).catch(()=>{});

    }catch(e){ setTimeout(connectPortAndInit,1000); }
  }

  function onMessageFromBackground(msg){
    if(!msg||!msg.type) return;
    if(msg.type==='page_scroll'){
      if(typeof msg.scrollHeight==='number') updateSpacerHeight(msg.scrollHeight);
      suppressUntil=Date.now()+60;
      const denom=Math.max(1,container.scrollHeight-container.clientHeight);
      container.scrollTop=Math.round(msg.scrollPercent*denom);
    }
    else if(msg.type==='page_resize'){ if(typeof msg.scrollHeight==='number') updateSpacerHeight(msg.scrollHeight); }
    else if(msg.type==='extract_snapshot'){ renderSnapshot(msg.snapshot); }
  }

  function updateSpacerHeight(h){ const minH=2000; spacer.style.height=`${Math.max(minH,Math.round(h))}px`; }

  function onPanelScroll(){
    if(Date.now()<suppressUntil) return; if(rafScheduled) return; rafScheduled=true;
    requestAnimationFrame(()=>{
      rafScheduled=false;
      const scrollTop=container.scrollTop, scrollHeight=container.scrollHeight, clientHeight=container.clientHeight;
      const denom=Math.max(1,scrollHeight-clientHeight);
      const percent=denom>0? scrollTop/denom:0;
      if(port && tabId!=null) port.postMessage({type:'panel_scroll',scrollPercent:percent,scrollTop,scrollHeight,clientHeight,tabId});
    });
  }

  container.addEventListener('scroll', onPanelScroll,{passive:true});

  // ------------------ EXTRACT ------------------
  function requestExtraction(){
    chrome.tabs.query({active:true,currentWindow:true},tabs=>{
      if(!tabs?.length) return;
      tabId=tabs[0].id;
      chrome.scripting.executeScript({target:{tabId}, files:['contentScript.js']},()=>{
        chrome.tabs.sendMessage(tabId,{type:'extract_text'}, response=>{
          if(chrome.runtime.lastError){ statusEl.textContent=`Unable to extract content: ${chrome.runtime.lastError.message}`; return; }
          renderSnapshot(response.snapshot);
        });
      });
    });
  }

  connectPortAndInit();
  requestExtraction();
})();
