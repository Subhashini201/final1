// contentScript.js
(function () {
  // ------------------ TEXT EXTRACTION ------------------
  function isVisible(el) {
    try {
      const style = window.getComputedStyle(el);
      if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') return false;
      const r = el.getBoundingClientRect();
      return r.width > 0 && r.height > 0;
    } catch (e) {
      return false;
    }
  }

  function normalizeText(s) {
    if (!s) return '';
    return s.replace(/\r/g,'').replace(/\t/g,' ').replace(/[ \u00A0]+/g,' ').trim();
  }

  function extractFromDocument(doc) {
    const sections = [];
    const selectors = [
      'h1,h2,h3,h4,h5,h6','p','div','div[contenteditable="true"]','div[contenteditable]:not([contenteditable="false"])','textarea'
    ];
    const candidateNodes = Array.from(doc.querySelectorAll(selectors.join(',')));
    const visited = new Set();

    candidateNodes.forEach(node=>{
      if(visited.has(node)) return;
      if(node.closest('nav, header, footer, .navbar, .site-header, .site-footer, .footer, [role="navigation"], [role="banner"]')) return;
      if(!isVisible(node)) return;

      const type = node.tagName.toLowerCase();
      let titleText = '';
      const paragraphs = [];

      if(type==='textarea'){
        const raw = node.value || '';
        const tmp = doc.createElement('div');
        tmp.innerHTML = raw;
        const text = normalizeText(tmp.textContent||raw);
        text.split(/\n\s*\n/).map(normalizeText).filter(Boolean).forEach(p=>paragraphs.push(p));
      } else {
        const text = normalizeText(node.innerText || node.textContent || '');
        if(!text) return;
        if(/^h[1-6]$/i.test(type)){
          titleText = text;
          paragraphs.push(text);
        } else {
          text.split(/\n\s*\n/).map(normalizeText).filter(Boolean).forEach(p=>paragraphs.push(p));
        }
      }

      if(paragraphs.length){
        sections.push({
          id: node.id||`auto-${Math.random().toString(36).slice(2,9)}`,
          tag: type,
          title: titleText,
          paragraphs
        });
        node.querySelectorAll && node.querySelectorAll('*').forEach(ch=>visited.add(ch));
      }
    });
    return sections;
  }

  function extractFromIframes() {
    const results = [];
    Array.from(document.querySelectorAll('iframe')).forEach(frame=>{
      try {
        const doc = frame.contentDocument;
        if(!doc) return;
        const frameSections = extractFromDocument(doc);
        if(frameSections.length){
          results.push({
            iframeId: frame.id || frame.name || null,
            src: frame.src || null,
            sections: frameSections
          });
        }
      } catch(e){ }
    });
    return results;
  }

  function extractPageSnapshot() {
    const doc = document;
    return {
      title: doc.title || '',
      url: location.href,
      timestamp: Date.now(),
      sections: extractFromDocument(doc),
      frames: extractFromIframes()
    };
  }

  // ------------------ SCROLL SYNC ------------------
  let port = null;
  let scrollRoot = document.scrollingElement || document.documentElement || document.body;
  let rafScheduled = false;
  let lastPercent = -1;
  let suppressUntil = 0;

  function connectPort() {
    try {
      port = chrome.runtime.connect({ name: 'content' });
      port.onDisconnect.addListener(()=>{ port=null; setTimeout(connectPort,500); });
      port.onMessage.addListener(onMessageFromPanel);
    } catch(e){ console.warn('Port connect failed', e); setTimeout(connectPort,1000); }
  }

  function onMessageFromPanel(msg){
    if(!msg || msg.type!=='panel_scroll') return;
    suppressUntil = Date.now()+60;
    const denom = Math.max(1, scrollRoot.scrollHeight - scrollRoot.clientHeight);
    scrollRoot.scrollTop = Math.round(msg.scrollPercent * denom);
  }

  function sendPageScroll() {
    if(!port) return;
    const denom = Math.max(1, scrollRoot.scrollHeight - scrollRoot.clientHeight);
    const percent = denom>0 ? (scrollRoot.scrollTop/denom) : 0;
    if(Math.abs(percent-lastPercent)<0.0005) return;
    lastPercent = percent;

    try {
      port.postMessage({
        type: 'page_scroll',
        scrollPercent: percent,
        scrollTop: scrollRoot.scrollTop,
        scrollHeight: scrollRoot.scrollHeight,
        clientHeight: scrollRoot.clientHeight
      });
    } catch(e){}
  }

  function onScrollHandler(){
    if(Date.now()<suppressUntil) return;
    if(rafScheduled) return;
    rafScheduled=true;
    requestAnimationFrame(()=>{
      rafScheduled=false;
      sendPageScroll();
    });
  }

  window.addEventListener('scroll', onScrollHandler, { passive: true });

  // ------------------ MESSAGE HANDLER ------------------
  chrome.runtime.onMessage.addListener((msg, sender, sendResponse)=>{
    if(!msg || !msg.type) return;
    if(msg.type==='extract_text'){
      sendResponse({ ok:true, snapshot: extractPageSnapshot() });
      return true;
    }
  });

  connectPort();
})();
