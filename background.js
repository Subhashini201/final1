const contentPorts = new Map(); // tabId -> content port
const panelPorts = new Map();   // tabId -> panel port

// Context menu to open panel
// chrome.runtime.onInstalled.addListener(() => {
//   chrome.contextMenus.create({ id:"open-side-panel", title:"Open DigiEdit Side Panel", contexts:["all"] });
// });

// chrome.contextMenus.onClicked.addListener(async (info, tab) => {
//   if (info.menuItemId==="open-side-panel" && tab?.id) {
//     try {
//       await chrome.sidePanel.setPanelOptions({ tabId: tab.id, path:"sidepanel.html" });
//       await chrome.sidePanel.open({ tabId: tab.id });
//     } catch(e){ console.warn(e); }
//   }
// });

// // Toolbar icon opens panel
// chrome.action.onClicked.addListener(async (tab) => {
//   if (!tab?.id) return;
//   try {
//     await chrome.sidePanel.setPanelOptions({ tabId: tab.id, path:"sidepanel.html" });
//     await chrome.sidePanel.open({ tabId: tab.id });
//   } catch(e){ console.warn(e); }
// });

chrome.action.onClicked.addListener(async (tab) => {
  try { await chrome.sidePanel.open({ tabId: tab.id }); } catch(e) {}
});

// Ports
chrome.runtime.onConnect.addListener(port => {
  const name = port.name||"";
  const tabId = port.sender?.tab?.id;

  // Content script port
  if (name==='content' && tabId!=null) {
    contentPorts.set(tabId, port);
    port.onMessage.addListener(msg=>{
      if (!msg?.type) return;

      // Scroll messages to panel
      if (msg.type==='page_scroll' || msg.type==='page_resize'){
        const p = panelPorts.get(tabId);
        if(p) p.postMessage(msg);
      }

      // Extraction request responses: forward if panel exists
      if(msg.type==='extract_snapshot'){
        const p = panelPorts.get(tabId);
        if(p) p.postMessage(msg);
      }
    });
    port.onDisconnect.addListener(()=>contentPorts.delete(tabId));
    return;
  }

  // Panel port
  if (name==='panel'){
    const onPanelMsg = msg=>{
      if(!msg?.type || typeof msg.tabId!=='number') return;
      const tid = msg.tabId;
      panelPorts.set(tid, port);

      port.onMessage.addListener(m=>{
        if(m.type==='panel_scroll'){
          const contentPort = contentPorts.get(tid);
          if(contentPort) contentPort.postMessage(m);
        }
      });

      port.onDisconnect.addListener(()=>panelPorts.delete(tid));
      port.onMessage.removeListener(onPanelMsg);
    };
    port.onMessage.addListener(onPanelMsg);
    return;
  }
});
