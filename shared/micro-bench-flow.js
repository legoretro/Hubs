// Blood Bank flowchart editor adapted for Microbiology Bench Workflow.
// Diagram content is stored through the Microbiology hub's existing save bridge.
var isAdmin=false;
function escText(value){return String(value==null?'':value).replace(/[&<>"']/g,function(ch){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]});}
function escAttr(value){return escText(value);}
function showToast(message,error){if(window.microBenchBridge)window.microBenchBridge.toast(message,error);}
function scheduleSave(){if(window.microBenchBridge)window.microBenchBridge.saveDraft();}
async function saveNotesNow(reason){return window.microBenchBridge?window.microBenchBridge.saveNow(reason):false;}
window.microBenchSetAdmin=function(value){isAdmin=Boolean(value);};
let flowZoom=.64,flowSelectedNodeId=null,flowSelectedLink=null,flowManualMode=false,flowLinkClickTargets=[],flowConnectFromId=null,flowDragJustEnded=false,flowPrintZoom=.58;
const FLOW_EXPORT_MIN_ZOOM=.04;
let flowUndoStack=[],flowRedoStack=[],flowIsRestoringHistory=false;
const FLOW_HISTORY_LIMIT=80;
const FLOW_NOTE_COLORS=['#e7f5c9','#dcf8df','#dff7ff','#fff4a8','#efe3ff','#ffe3c2','#d8ecff','#f6dfc8','#f0f0f0','#ffffff'];
const FLOW_DEFAULT_NOTE_COLOR=FLOW_NOTE_COLORS[0];
const FLOW_FILL_COLORS=['#ffffff','#dff4eb','#c9ecd9','#e7f5c9','#dff7ff','#fff4a8','#efe3ff','#ffe3c2','#f0f0f0','#ffd7df'];
const FLOW_BORDER_COLORS=['#1a7a5e','#0b4f3d','#74b894','#aac478','#9ccfe1','#d6bc53','#c5aaea','#e4b174','#a0aca5','#e6a8b8'];
const FLOW_COLOR_NAMES=['White','Mint','Green','Lime','Blue','Yellow','Lilac','Peach','Grey','Pink'];
const FLOW_FONT_OPTIONS=[{id:'georgia',label:'Georgia',stack:"Georgia,'Times New Roman',serif"},{id:'arial',label:'Arial',stack:'Arial,Helvetica,sans-serif'},{id:'verdana',label:'Verdana',stack:'Verdana,Geneva,sans-serif'},{id:'trebuchet',label:'Trebuchet',stack:"'Trebuchet MS',Arial,sans-serif"},{id:'courier',label:'Courier',stack:"'Courier New',Courier,monospace"}];
const FLOWCHART_DEFAULT_DATA={rootId:'bench_start',font:'arial',nodes:{bench_start:{id:'bench_start',type:'step',text:'Specimen received in lab',fillColor:'#dff4eb',borderColor:'#0b4f3d',branches:[]}}};
function autoGrowTextArea(el) {
  if (!el || !el.tagName || el.tagName.toLowerCase() !== 'textarea') return;
  el.style.height = 'auto';
  el.style.height = Math.max(el.scrollHeight, 26) + 'px';
}

function autoGrowTextAreas(root) {
  if (!root) return;
  root.querySelectorAll('textarea').forEach(autoGrowTextArea);
}

function cloneFlowchartData(data) {
  return JSON.parse(JSON.stringify(data || FLOWCHART_DEFAULT_DATA));
}

function flowId(prefix) {
  return prefix + '_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 7);
}

function normalizeFlowNodeType(type) {
  type = String(type || '').toLowerCase();
  if (type === 'question' || type === 'terminal' || type === 'plain') return type;
  return 'step';
}

function normalizeFlowPaletteColor(color, palette, fallback) {
  color = String(color || '').toLowerCase();
  return palette.indexOf(color) >= 0 ? color : fallback;
}

function normalizeFlowNoteColor(color) {
  return normalizeFlowPaletteColor(color, FLOW_NOTE_COLORS, FLOW_DEFAULT_NOTE_COLOR);
}

function normalizeFlowFillColor(color) {
  return normalizeFlowPaletteColor(color, FLOW_FILL_COLORS, FLOW_FILL_COLORS[0]);
}

function normalizeFlowBorderColor(color) {
  return normalizeFlowPaletteColor(color, FLOW_BORDER_COLORS, FLOW_BORDER_COLORS[0]);
}

function normalizeFlowFont(font) {
  font = String(font || '').toLowerCase();
  return FLOW_FONT_OPTIONS.some(function(option){ return option.id === font; }) ? font : FLOW_FONT_OPTIONS[0].id;
}

function flowFontStack(font) {
  const option = FLOW_FONT_OPTIONS.find(function(item){ return item.id === normalizeFlowFont(font); });
  return option ? option.stack : FLOW_FONT_OPTIONS[0].stack;
}

function normalizeFlowchartData(data) {
  data = data && typeof data === 'object' ? data : FLOWCHART_DEFAULT_DATA;
  const srcNodes = data.nodes && typeof data.nodes === 'object' ? data.nodes : {};
  const nodes = {};
  Object.keys(srcNodes).forEach(function(id) {
    const src = srcNodes[id] || {};
    const cleanId = String(src.id || id);
    nodes[cleanId] = {
      id: cleanId,
      type: normalizeFlowNodeType(src.type),
      text: String(src.text || src.label || (src.type === 'question' ? 'New question?' : 'New step')),
      fillColor: normalizeFlowFillColor(src.fillColor),
      borderColor: normalizeFlowBorderColor(src.borderColor),
      note: String(src.note || ''),
      noteOpen: Boolean(src.noteOpen || src.note),
      noteColor: normalizeFlowNoteColor(src.noteColor),
      branches: Array.isArray(src.branches) ? src.branches.map(function(branch) {
        return {
          id: String(branch.id || flowId('branch')),
          label: branch.label == null ? 'Next' : String(branch.label),
          to: String(branch.to || ''),
          fromSide: ['top','left','bottom','right'].includes(branch.fromSide) ? branch.fromSide : '',
          toSide: ['top','left','bottom','right'].includes(branch.toSide) ? branch.toSide : ''
        };
      }).filter(function(branch) {
        return branch.to && srcNodes[branch.to];
      }) : []
    };
  });
  let rootId = data.rootId && nodes[data.rootId] ? data.rootId : Object.keys(nodes)[0];
  if (!rootId) return cloneFlowchartData(FLOWCHART_DEFAULT_DATA);
  const positions = {};
  if (data.positions && typeof data.positions === 'object') Object.keys(data.positions).forEach(function(id){
    const point = data.positions[id];
    if (!nodes[id] || !point || !Number.isFinite(Number(point.x)) || !Number.isFinite(Number(point.y))) return;
    positions[id] = {x:Math.max(0,Math.min(50000,Number(point.x))),y:Math.max(0,Math.min(50000,Number(point.y)))};
  });
  return {rootId:rootId, font:normalizeFlowFont(data.font), arrowColor:data.arrowColor==='black'?'black':'green', nodes:nodes, positions:positions, positionsLocked:Boolean(data.positionsLocked), manualPositions:data.manualPositions==null?Boolean(data.positionsLocked):Boolean(data.manualPositions)};
}

let activeFlowDiagramId='main';
function getFlowDiagrams(){return window.microBenchBridge?window.microBenchBridge.getDiagrams():{main:{name:'Bench Workflow',data:FLOWCHART_DEFAULT_DATA}};}
function currentFlowDiagram(){var diagrams=getFlowDiagrams();if(!diagrams[activeFlowDiagramId])activeFlowDiagramId=Object.keys(diagrams)[0];return diagrams[activeFlowDiagramId];}
function getFlowchartData(){return normalizeFlowchartData(currentFlowDiagram().data);}
function storeFlowchartData(data){var diagrams=getFlowDiagrams();currentFlowDiagram();window.microBenchBridge.setDiagrams(Object.assign({},diagrams,{[activeFlowDiagramId]:{name:diagrams[activeFlowDiagramId].name,data:normalizeFlowchartData(data)}}));}
function selectFlowDiagram(id){
  if(!getFlowDiagrams()[id])return;
  activeFlowDiagramId=id;flowUndoStack=[];flowRedoStack=[];flowSelectedNodeId=null;flowSelectedLink=null;flowConnectFromId=null;
  renderFlowchart();fitFlowchart();
}
function addFlowDiagram(){
  if(!isAdmin)return;
  var diagrams=getFlowDiagrams(),count=Object.keys(diagrams).length;
  if(count>=10){showToast('You can keep up to 10 diagrams.',true);return;}
  var id=flowId('diagram'),root=flowId('start');
  window.microBenchBridge.setDiagrams(Object.assign({},diagrams,{[id]:{name:'Diagram '+(count+1),data:{rootId:root,nodes:{[root]:{id:root,type:'step',text:'Start',branches:[]}}}}}));
  scheduleSave();selectFlowDiagram(id);
}
function duplicateFlowchartData(data){
  var clean=normalizeFlowchartData(data),ids={};
  Object.keys(clean.nodes).forEach(function(id){ids[id]=flowId('node');});
  var nodes={};
  Object.keys(clean.nodes).forEach(function(id){
    var node=clean.nodes[id];
    nodes[ids[id]]=Object.assign({},node,{id:ids[id],branches:(node.branches||[]).map(function(branch){return Object.assign({},branch,{id:flowId('branch'),to:ids[branch.to]||branch.to});})});
  });
  const positions={};
  Object.keys(clean.positions).forEach(function(id){positions[ids[id]]=clean.positions[id];});
  return normalizeFlowchartData({rootId:ids[clean.rootId],font:clean.font,arrowColor:clean.arrowColor,nodes:nodes,positions:positions,positionsLocked:clean.positionsLocked,manualPositions:clean.manualPositions});
}
function duplicateFlowDiagram(){
  if(!isAdmin)return;
  var diagrams=getFlowDiagrams(),count=Object.keys(diagrams).length;
  if(count>=10){showToast('You can keep up to 10 diagrams.',true);return;}
  var current=currentFlowDiagram(),base=String(current.name||'Diagram').trim()||'Diagram',n=2,name=base+' ('+n+')';
  while(Object.keys(diagrams).some(function(id){return String(diagrams[id].name||'').toLowerCase()===name.toLowerCase();})){n++;name=base+' ('+n+')';}
  var id=flowId('diagram');window.microBenchBridge.setDiagrams(Object.assign({},diagrams,{[id]:{name:name,data:duplicateFlowchartData(current.data)}}));
  scheduleSave();selectFlowDiagram(id);
}
function renameFlowDiagram(value,finalize){
  if(!isAdmin)return;
  var name=String(value==null?'':value).slice(0,80),cleanName=finalize?name.trim():name;
  if(!cleanName.trim()){if(finalize)renderFlowDiagramTabs();return;}
  var diagrams=getFlowDiagrams(),current=diagrams[activeFlowDiagramId];if(!current)return;
  window.microBenchBridge.setDiagrams(Object.assign({},diagrams,{[activeFlowDiagramId]:{name:cleanName,data:current.data}}));
  scheduleSave();
  var select=document.getElementById('flowDiagramSelect'),option=select&&Array.from(select.options).find(function(item){return item.value===activeFlowDiagramId;});
  if(option)option.textContent=cleanName;
  if(finalize){var input=document.getElementById('flowDiagramName');if(input)input.value=cleanName;}
}
function deleteFlowDiagram(){
  if(!isAdmin)return;
  var diagrams=getFlowDiagrams();if(Object.keys(diagrams).length===1){showToast('Keep at least one diagram.',true);return;}
  if(!confirm('Delete "'+currentFlowDiagram().name+'"?'))return;
  var remaining=Object.assign({},diagrams);delete remaining[activeFlowDiagramId];
  window.microBenchBridge.setDiagrams(remaining);
  scheduleSave();selectFlowDiagram(Object.keys(remaining)[0]);
}
function renderFlowDiagramTabs(){
  var select=document.getElementById('flowDiagramSelect');if(!select)return;
  var diagrams=getFlowDiagrams();currentFlowDiagram();
  select.innerHTML=Object.keys(diagrams).map(function(id){return '<option value="'+escAttr(id)+'" '+(id===activeFlowDiagramId?'selected':'')+'>'+escText(diagrams[id].name)+'</option>';}).join('');
  document.getElementById('flowDiagramName').value=currentFlowDiagram().name;
  document.getElementById('flowAddDiagram').disabled=Object.keys(diagrams).length>=10;
  document.getElementById('flowDuplicateDiagram').disabled=Object.keys(diagrams).length>=10;
  document.getElementById('flowDiagramCount').textContent=Object.keys(diagrams).length+' / 10';
}
function exportAllFlowcharts(){
  const diagrams=getFlowDiagrams(),ids=Object.keys(diagrams);
  printBenchDiagrams(ids);
}
function fitBenchPrintChart(chart,data){
  layoutBloodBankFlow(chart,{print:true,positions:data.positions,locked:data.positionsLocked,manual:data.manualPositions});
  const stage=chart.querySelector('.flow-tree');
  const boxes=Array.from(stage.querySelectorAll('[data-flow-node-id]')).map(function(node){
    const el=node.closest('.flow-node-wrap');
    return {el:el,x:parseFloat(el.style.left)||0,y:parseFloat(el.style.top)||0,w:el.offsetWidth,h:el.offsetHeight};
  });
  if(!boxes.length)return;
  const pad=36,minX=Math.min(...boxes.map(b=>b.x)),minY=Math.min(...boxes.map(b=>b.y));
  const maxX=Math.max(...boxes.map(b=>b.x+b.w)),maxY=Math.max(...boxes.map(b=>b.y+b.h));
  const width=maxX-minX+pad*2,baseHeight=maxY-minY+pad*2;
  const panel=chart.closest('.bench-print-panel');
  const availableWidth=Math.max(1,panel.clientWidth-8);
  const availableHeight=Math.max(1,panel.clientHeight-8);
  const widthZoom=Math.min(1.25,availableWidth/width);
  const stretch=Math.max(1,Math.min(2.7,availableHeight/(baseHeight*widthZoom)*.9));
  boxes.forEach(function(b){b.el.style.left=(b.x-minX+pad)+'px';b.el.style.top=((b.y-minY)*stretch+pad)+'px';});
  const height=(maxY-minY)*stretch+pad*2;
  const zoom=Math.max(FLOW_EXPORT_MIN_ZOOM,Math.min(1.25,availableWidth/width,availableHeight/height));
  stage.style.width=width+'px';stage.style.height=height+'px';stage.style.zoom=String(zoom);
  chart.style.setProperty('--bench-page-zoom',String(zoom));
  chart.style.width=Math.ceil(width*zoom)+'px';chart.style.height=Math.ceil(height*zoom)+'px';
  routeBloodBankFlow(chart);
}
function copyVisibleBenchChart(target){
  const source=document.getElementById('flowchartPreview');
  if(!source||!source.querySelector('.flow-link-layer')||!source.querySelector('[data-flow-node-id]'))return false;
  const sourceRect=source.getBoundingClientRect();
  const parts=Array.from(source.querySelectorAll('.flow-node,.flow-note-card'));
  const pad=40;
  const minX=Math.min(...parts.map(el=>el.getBoundingClientRect().left-sourceRect.left))-pad;
  const minY=Math.min(...parts.map(el=>el.getBoundingClientRect().top-sourceRect.top))-pad;
  const maxX=Math.max(...parts.map(el=>el.getBoundingClientRect().right-sourceRect.left))+pad;
  const maxY=Math.max(...parts.map(el=>el.getBoundingClientRect().bottom-sourceRect.top))+pad;
  const width=maxX-minX,height=maxY-minY;
  const panel=target.closest('.bench-print-panel');
  const scale=Math.min(1.5,(panel.clientWidth-8)/width,(panel.clientHeight-8)/height);
  const copy=source.cloneNode(true);
  copy.removeAttribute('id');copy.classList.add('flow-print-copy');
  copy.querySelectorAll('.selected,.connect-target').forEach(function(el){el.classList.remove('selected','connect-target');});
  copy.querySelectorAll('.flow-node-tools,.flow-snap-guide,svg path[stroke="#ffcf00"]').forEach(function(el){el.remove();});
  const ids={};
  copy.querySelectorAll('[id]').forEach(function(el){const old=el.id;ids[old]=old+'-bench-print';el.id=ids[old];});
  copy.querySelectorAll('[marker-end]').forEach(function(el){
    const old=el.getAttribute('marker-end');
    Object.keys(ids).forEach(function(id){if(old==='url(#'+id+')')el.setAttribute('marker-end','url(#'+ids[id]+')');});
  });
  copy.style.width=source.offsetWidth+'px';copy.style.height=source.offsetHeight+'px';
  copy.style.transform='translate('+(-minX*scale)+'px,'+(-minY*scale)+'px) scale('+scale+')';
  target.classList.add('flow-print-clone');
  target.style.width=Math.ceil(width*scale)+'px';target.style.height=Math.ceil(height*scale)+'px';
  target.replaceChildren(copy);
  return true;
}
function printBenchDiagrams(ids){
  clearBenchPrint();
  const diagrams=getFlowDiagrams();
  const sheets=ids.map(function(id){
    return {id:id,title:id==='main'?'Bench Workflow':diagrams[id].name,data:normalizeFlowchartData(diagrams[id].data)};
  });
  const host=document.createElement('div');host.id='benchPrintPages';host.className='bench-print-pages bench-print-preparing';
  const wasAdmin=isAdmin,wasSelected=flowSelectedNodeId,wasLink=flowSelectedLink;
  isAdmin=false;flowSelectedNodeId=null;flowSelectedLink=null;
  host.innerHTML=sheets.map(function(sheet){
    const data=sheet.data;
    return '<article class="bench-print-page"><h1>'+escText(sheet.title)+'</h1><div class="bench-print-area"><div class="bench-print-panel"><div class="bench-print-chart flow-export-wrap" data-arrow-color="'+data.arrowColor+'"><svg class="flow-link-layer" aria-hidden="true"></svg><div class="flow-tree">'+renderFlowGraph(data)+'</div>'+flowConnectionMarkers(data)+'</div></div></div></article>';
  }).join('');
  isAdmin=wasAdmin;flowSelectedNodeId=wasSelected;flowSelectedLink=wasLink;
  document.getElementById('benchWorkflow').appendChild(host);
  host.querySelectorAll('.bench-print-chart').forEach(function(chart,index){
    if(sheets[index].id!==activeFlowDiagramId||!copyVisibleBenchChart(chart))fitBenchPrintChart(chart,sheets[index].data);
  });
  host.classList.remove('bench-print-preparing');
  document.body.classList.add('bench-printing','bench-printing-all');
  applyBenchExportMode();
  requestAnimationFrame(function(){window.print();});
}
function applyBenchExportMode(){document.body.classList.toggle('bench-grayscale-export',document.getElementById('benchExportMode')?.value==='grayscale');}
function clearBenchPrint(){document.body.classList.remove('bench-printing','bench-printing-all','bench-grayscale-export');const pages=document.getElementById('benchPrintPages');if(pages)pages.remove();}
function openFlowExportDetails(){exportFlowchart();}
function flowchartHistorySnapshot(data) {
  return JSON.stringify(normalizeFlowchartData(data || getFlowchartData()));
}

function updateFlowHistoryButtons() {
  const undo = document.getElementById('flowUndoBtn');
  const redo = document.getElementById('flowRedoBtn');
  if (undo) undo.disabled = !flowUndoStack.length;
  if (redo) redo.disabled = !flowRedoStack.length;
}

function rememberFlowchartHistory(nextData) {
  if (flowIsRestoringHistory) return;
  const before = flowchartHistorySnapshot(getFlowchartData());
  const after = flowchartHistorySnapshot(nextData);
  if (before === after) return;
  if (flowUndoStack[flowUndoStack.length - 1] !== before) {
    flowUndoStack.push(before);
    if (flowUndoStack.length > FLOW_HISTORY_LIMIT) flowUndoStack.shift();
  }
  flowRedoStack = [];
}

function restoreFlowchartHistory(snapshot) {
  if (!snapshot) return;
  let data;
  try {
    data = normalizeFlowchartData(JSON.parse(snapshot));
  } catch(e) {
    data = cloneFlowchartData(FLOWCHART_DEFAULT_DATA);
  }
  flowIsRestoringHistory = true;
  storeFlowchartData(data);
  scheduleSave();
  if (!flowSelectedNodeId || !data.nodes[flowSelectedNodeId]) flowSelectedNodeId = data.rootId;
  renderFlowchart();
  flowIsRestoringHistory = false;
  updateFlowHistoryButtons();
}

function undoFlowchartChange() {
  if (!isAdmin) { showToast('Unlock admin first', true); return; }
  const previous = flowUndoStack.pop();
  if (!previous) { updateFlowHistoryButtons(); return; }
  flowRedoStack.push(flowchartHistorySnapshot(getFlowchartData()));
  restoreFlowchartHistory(previous);
  showToast('Flowchart undo');
}

function redoFlowchartChange() {
  if (!isAdmin) { showToast('Unlock admin first', true); return; }
  const next = flowRedoStack.pop();
  if (!next) { updateFlowHistoryButtons(); return; }
  flowUndoStack.push(flowchartHistorySnapshot(getFlowchartData()));
  if (flowUndoStack.length > FLOW_HISTORY_LIMIT) flowUndoStack.shift();
  restoreFlowchartHistory(next);
  showToast('Flowchart redo');
}

function saveFlowchartData(data, rerender, options) {
  if (!isAdmin) return;
  const clean = normalizeFlowchartData(data);
  options = options || {};
  if (!options.skipHistory) rememberFlowchartHistory(clean);
  storeFlowchartData(clean);
  scheduleSave();
  if (rerender) renderFlowchart();
  else updateFlowMeta(clean);
  updateFlowHistoryButtons();
}

async function saveFlowchartNow() {
  if (!isAdmin) { showToast('Unlock admin first', true); return; }
  storeFlowchartData(getFlowchartData());
  const ok = await saveNotesNow('flowchart_manual');
  showToast(ok ? 'Flowchart saved online' : 'Online save failed. Your device backup is kept.', !ok);
}

function resetFlowchartExample() {
  if (!isAdmin) { showToast('Unlock admin first', true); return; }
  if (!confirm('Replace this flowchart with the starter example?')) return;
  saveFlowchartData(cloneFlowchartData(window.microBenchBridge.starterData()), true);
}

function renderFlowchart() {
  const view=document.getElementById('flowchartViewport');
  const pos={x:window.scrollX,y:window.scrollY,left:view.scrollLeft,top:view.scrollTop};
  renderFlowDiagramTabs();
  renderFlowchartPreview(getFlowchartData());
  view.scrollLeft=pos.left;view.scrollTop=pos.top;
  window.scrollTo(pos.x,pos.y);
  requestAnimationFrame(function(){view.scrollLeft=pos.left;view.scrollTop=pos.top;window.scrollTo(pos.x,pos.y);});
}

function setBenchArrowColor(value){
  if(!isAdmin)return;
  const data=getFlowchartData();
  data.arrowColor=value==='black'?'black':'green';
  saveFlowchartData(data,true);
}

function updateFlowMeta(data) {
  const meta = document.getElementById('flowchartMeta');
  const zoomLabel = document.getElementById('flowZoomLabel');
  if (zoomLabel) zoomLabel.textContent = Math.round(flowZoom * 100) + '%';
  if (!meta) return;
  data = normalizeFlowchartData(data || getFlowchartData());
  const ids = Object.keys(data.nodes);
  const questions = ids.filter(function(id){ return data.nodes[id].type === 'question'; }).length;
  const notes = ids.filter(function(id){ return data.nodes[id].note; }).length;
  meta.textContent = ids.length + ' boxes / ' + questions + ' questions' + (notes ? ' / ' + notes + ' notes' : '');
}

function renderFlowGraph(data){
  var flat={rootId:data.rootId,font:data.font,nodes:{}};
  Object.keys(data.nodes).forEach(function(id){flat.nodes[id]=Object.assign({},data.nodes[id],{branches:[]});});
  return Object.keys(flat.nodes).map(function(id){return renderFlowNode(flat,id,[],{primaryParent:{}},null);}).join('');
}
function renderFlowchartPreview(data) {
  const preview = document.getElementById('flowchartPreview');
  if (!preview) return;
  preview.dataset.arrowColor=data.arrowColor;
  const arrowSelect=document.getElementById('benchArrowColor');
  if(arrowSelect)arrowSelect.value=data.arrowColor;
  if (!preview.dataset.traceBound) {
    preview.dataset.traceBound='true';
    preview.addEventListener('pointerover',function(event){
      const node=event.target.closest&&event.target.closest('[data-flow-node-id]');
      if (!node || preview.dataset.traceHover===node.dataset.flowNodeId) return;
      preview.dataset.traceHover=node.dataset.flowNodeId;
      updateFlowRouteFocus(preview);
    });
    preview.addEventListener('pointerout',function(event){
      const node=event.target.closest&&event.target.closest('[data-flow-node-id]');
      const next=event.relatedTarget&&event.relatedTarget.closest&&event.relatedTarget.closest('[data-flow-node-id]');
      if (!node || node===next) return;
      delete preview.dataset.traceHover;
      updateFlowRouteFocus(preview);
    });
  }
  delete preview.dataset.traceHover;
  delete preview.dataset.tracePinned;
  data = normalizeFlowchartData(data);
  if (flowSelectedLink && !getFlowSelectedConnection(data)) flowSelectedLink = null;
  if (flowSelectedLink) flowSelectedNodeId = null;
  else if (!flowSelectedNodeId || !data.nodes[flowSelectedNodeId]) flowSelectedNodeId = data.rootId;
  applyFlowFont(data);
  const layout = buildFlowLayoutInfo(data);
  preview.innerHTML = '<svg id="flowLinkLayer" class="flow-link-layer" aria-hidden="true"></svg><div class="flow-tree" id="flowStage">' + renderFlowGraph(data) + '</div>'+flowConnectionMarkers(data);
  preview.classList.toggle('flow-manual-mode',flowManualMode&&isAdmin);
  layoutBloodBankFlow(preview,{positions:data.positions,manual:flowManualMode&&isAdmin,locked:data.positionsLocked});
  updateFlowManualControls(data);
  applyFlowZoom();
  updateFlowMeta(data);
  renderFlowSelectionPanel(data);
  updateFlowHistoryButtons();
  scheduleFlowLinkDraw(data);
}

function applyFlowFont(data) {
  const card = document.querySelector('#benchWorkflow .flow-builder-card');
  if (card) card.style.setProperty('--flow-font-family', flowFontStack((data || getFlowchartData()).font));
}

function buildFlowLayoutInfo(data) {
  var primaryParent={},seen={};seen[data.rootId]=true;
  var queue=[data.rootId];
  for(var i=0;i<queue.length;i++){
    var id=queue[i];(data.nodes[id].branches||[]).forEach(function(b){
      if(!data.nodes[b.to]||seen[b.to])return;seen[b.to]=true;primaryParent[b.to]=id;queue.push(b.to);
    });
  }
  return {primaryParent:primaryParent};
}

function isFlowLinkBranch(data, parentId, branch, path, layout) {
  if (!branch || !data.nodes[branch.to]) return false;
  if (path && path.indexOf(branch.to) !== -1) return true;
  layout = layout || buildFlowLayoutInfo(data);
  return Boolean(layout.primaryParent[branch.to] && layout.primaryParent[branch.to] !== parentId);
}

function collectFlowLinkBranches(data) {
  data = normalizeFlowchartData(data);
  const links = [];
  const layout = buildFlowLayoutInfo(data);
  const seen = {};
  function walk(id, path) {
    if (!data.nodes[id] || seen[id]) return;
    seen[id] = true;
    (data.nodes[id].branches || []).forEach(function(branch) {
      if (!data.nodes[branch.to]) return;
      if (isFlowLinkBranch(data, id, branch, path, layout)) {
        links.push({from:id, to:branch.to, branchId:branch.id, label:branch.label || 'Next'});
      } else {
        walk(branch.to, path.concat(id));
      }
    });
  }
  walk(data.rootId, []);
  return links;
}

function flowConnectionMarkers(data){
  var cross=collectFlowLinkBranches(data);
  return Object.keys(data.nodes).map(function(id){return data.nodes[id].branches.map(function(b){
    var isCross=cross.some(function(c){return c.from===id&&c.branchId===b.id;});
    var selected=flowSelectedLink&&flowSelectedLink.from===id&&flowSelectedLink.branchId===b.id;
    return '<span hidden class="flow-link-marker" data-flow-link-from="'+escAttr(id)+'" data-flow-link-to="'+escAttr(b.to)+'" data-branch-id="'+escAttr(b.id)+'" data-cross="'+isCross+'" data-label="'+escAttr(b.label)+'" data-from-side="'+escAttr(b.fromSide||'')+'" data-to-side="'+escAttr(b.toSide||'')+'" data-selected="'+Boolean(selected)+'"></span>';
  }).join('');}).join('');
}
let flowLinkDrawTimer=null;
function scheduleFlowLinkDraw(data) {
  clearTimeout(flowLinkDrawTimer);
  flowLinkDrawTimer=setTimeout(function(){drawFlowLinkLines(getFlowchartData());},80);
}
function drawFlowLinkLines(data) {
  var preview=document.getElementById('flowchartPreview');if(!preview||!preview.getBoundingClientRect().width)return;
  data=normalizeFlowchartData(data||getFlowchartData());
  preview.querySelectorAll('.flow-link-marker').forEach(function(el){el.remove();});
  preview.insertAdjacentHTML('beforeend',flowConnectionMarkers(data));
  layoutBloodBankFlow(preview,{positions:data.positions,locked:data.positionsLocked});
  flowLinkClickTargets=routeBloodBankFlow(preview);
  updateFlowRouteFocus(preview);
}
function updateFlowRouteFocus(preview) {
  if (!preview) return;
  const id=preview.dataset.traceHover||preview.dataset.tracePinned;
  preview.querySelectorAll('.flow-link-path,.flow-route-label,.flow-route-label-bg').forEach(function(part){
    const active=Boolean(id&&(part.dataset.flowLinkFrom===id||part.dataset.flowLinkTo===id));
    part.classList.toggle('flow-trace-active',active);
    part.classList.toggle('flow-trace-dim',Boolean(id&&!active));
  });
}
window.addEventListener('resize',function(){scheduleFlowLinkDraw();});

function sampleFlowConnectorPoints(x1, y1, cx1, cy1, cx2, cy2, x2, y2) {
  const points = [];
  for (let i = 0; i <= 24; i++) {
    const t = i / 24;
    const u = 1 - t;
    points.push({
      x:u * u * u * x1 + 3 * u * u * t * cx1 + 3 * u * t * t * cx2 + t * t * t * x2,
      y:u * u * u * y1 + 3 * u * u * t * cy1 + 3 * u * t * t * cy2 + t * t * t * y2
    });
  }
  return points;
}

function distanceToFlowSegment(point, a, b) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lengthSq = dx * dx + dy * dy;
  if (!lengthSq) return Math.hypot(point.x - a.x, point.y - a.y);
  const t = Math.max(0, Math.min(1, ((point.x - a.x) * dx + (point.y - a.y) * dy) / lengthSq));
  const x = a.x + t * dx;
  const y = a.y + t * dy;
  return Math.hypot(point.x - x, point.y - y);
}

function distanceToFlowConnector(point, target) {
  let best = Infinity;
  for (let i = 0; i < target.points.length - 1; i++) {
    best = Math.min(best, distanceToFlowSegment(point, target.points[i], target.points[i + 1]));
  }
  return best;
}

function isFlowEditableTarget(target) {
  return Boolean(target && target.closest && target.closest('.flow-node,.flow-note-card,.flow-edge-label,.flow-node-tools,.flow-selection-panel,button,select,input,textarea,[contenteditable="true"]'));
}

function handleFlowPreviewClick(event) {
  if (!isAdmin || !event) return;
  const routeLabel = event.target && event.target.closest && event.target.closest('.flow-route-label[data-branch-id]');
  if (routeLabel) {
    selectFlowConnectionLine(routeLabel.dataset.flowLinkFrom, routeLabel.dataset.branchId);
    return;
  }
  if (isFlowEditableTarget(event.target)) return;
  const preview = document.getElementById('flowchartPreview');
  if (!preview) return;
  const rect = preview.getBoundingClientRect();
  const pageScale = rect.width / Math.max(preview.offsetWidth, 1) || 1;
  const point = {x:(event.clientX - rect.left) / pageScale, y:(event.clientY - rect.top) / pageScale};
  let bestTarget = null;
  let bestDistance = 18 / pageScale;
  flowLinkClickTargets.forEach(function(target) {
    const distance = distanceToFlowConnector(point, target);
    if (distance < bestDistance) {
      bestDistance = distance;
      bestTarget = target;
    }
  });
  if (bestTarget) {
    event.preventDefault();
    event.stopPropagation();
    selectFlowConnectionLine(bestTarget.from, bestTarget.branchId);
  } else if (flowSelectedLink) {
    clearFlowConnectionSelection();
  }
}

function applyFlowZoom() {
  const stage = document.getElementById('flowStage');
  if (stage) {
    stage.style.zoom = String(flowZoom);
    const preview=document.getElementById('flowchartPreview');
    preview.style.width=(parseFloat(stage.style.width)*flowZoom)+'px';
    preview.style.height=(parseFloat(stage.style.height)*flowZoom)+'px';
  }
  updateFlowMeta(getFlowchartData());
  scheduleFlowLinkDraw(getFlowchartData());
}

function setFlowchartZoom(value) {
  flowZoom = Math.max(.04, Math.min(1.4, Number(value) || .64));
  applyFlowZoom();
}

function zoomFlowchart(delta) {
  setFlowchartZoom(flowZoom + delta);
}

function fitFlowchart() {
  const viewport = document.getElementById('flowchartViewport');
  const stage = document.getElementById('flowStage');
  if (!viewport || !stage) return;
  flowZoom = 1;
  applyFlowZoom();
  const ratio = (viewport.clientWidth - 36) / Math.max(parseFloat(stage.style.width) || stage.scrollWidth, 1);
  setFlowchartZoom(Math.max(.62, Math.min(1, ratio)));
  viewport.scrollLeft = 0;
  viewport.scrollTop = 0;
}

function fitFlowchartForLandscape() {
  const viewport = document.getElementById('flowchartViewport');
  const stage = document.getElementById('flowStage');
  if (!viewport || !stage) return;
  flowZoom = 1;
  applyFlowZoom();
  const pageWidth = viewport.clientWidth - 36;
  const pageHeight = viewport.clientHeight - 36;
  const ratio = Math.min(pageWidth / Math.max(parseFloat(stage.style.width) || stage.scrollWidth, 1), pageHeight / Math.max(parseFloat(stage.style.height) || stage.scrollHeight, 1), 1);
  setFlowchartZoom(Math.max(.04, Math.min(1, ratio)));
  flowPrintZoom = flowZoom;
  const card = document.querySelector('#benchWorkflow .flow-builder-card');
  if (card) card.style.setProperty('--flow-print-zoom', String(flowPrintZoom));
  viewport.scrollLeft = 0;
  viewport.scrollTop = 0;
}

function exportFlowchart(){
  printBenchDiagrams([activeFlowDiagramId]);
}
window.addEventListener('afterprint',clearBenchPrint);
function flowOptionHtml(values, labels, selected) {
  return values.map(function(value, index) {
    return '<option value="' + escAttr(value) + '"' + (value === selected ? ' selected' : '') + '>' + escText(labels[index] || value) + '</option>';
  }).join('');
}
function flowPortOptionHtml(selected) {
  return (selected ? '' : '<option value="" selected disabled>Choose side…</option>') +
    flowOptionHtml(['top','left','bottom','right'],['1 · Top','2 · Left','3 · Bottom','4 · Right'],selected);
}

function getFlowSelectedNode(data) {
  data = normalizeFlowchartData(data || getFlowchartData());
  if (!flowSelectedNodeId || !data.nodes[flowSelectedNodeId]) flowSelectedNodeId = data.rootId;
  return data.nodes[flowSelectedNodeId] || data.nodes[data.rootId] || null;
}

function getFlowSelectedConnection(data) {
  data = normalizeFlowchartData(data || getFlowchartData());
  if (!flowSelectedLink) return null;
  const parent = data.nodes[flowSelectedLink.from];
  if (!parent) return null;
  const branch = (parent.branches || []).find(function(item){ return item.id === flowSelectedLink.branchId; });
  if (!branch || !data.nodes[branch.to]) return null;
  return {parent:parent, branch:branch, target:data.nodes[branch.to]};
}

function renderFlowSelectionPanel(data) {
  const panel = document.getElementById('flowSelectionPanel');
  if (!panel) return;
  data = normalizeFlowchartData(data || getFlowchartData());
  const selectedConnection = getFlowSelectedConnection(data);
  if (selectedConnection) {
    const siblings = (selectedConnection.parent.branches || []).filter(function(branch){return data.nodes[branch.to];});
    const branchIndex = siblings.findIndex(function(branch){return branch.id===selectedConnection.branch.id;});
    const arrowPresets = ['Next','Yes','No','Negative','Positive'];
    const arrowLabel = selectedConnection.branch.label == null ? 'Next' : selectedConnection.branch.label;
    const customArrowLabel = arrowPresets.indexOf(arrowLabel) < 0;
    panel.innerHTML =
      '<div class="flow-selected-title">Current selected<strong>Line: ' + escText(selectedConnection.parent.text || 'Box') + ' -> ' + escText(selectedConnection.target.text || 'Box') + '</strong></div>' +
      '<label class="flow-control">Arrow label<select class="flow-select" onchange="chooseSelectedArrowLabel(this.value)">' + flowOptionHtml(arrowPresets,['No label','Yes','No','Negative','Positive'],customArrowLabel?'':arrowLabel) + '<option value="custom"'+(customArrowLabel?' selected':'')+'>Custom text…</option></select></label>' +
      '<label class="flow-control">Custom label<input class="flow-select" id="flowCustomArrowLabel" maxlength="50" placeholder="Type any arrow label" value="'+escAttr(customArrowLabel?arrowLabel:'')+'" onchange="setSelectedArrowLabel(this.value)" onkeydown="if(event.key===\'Enter\'){event.preventDefault();this.blur()}"></label>' +
      '<details class="flow-connection-move"><summary>Move connection</summary><div class="flow-connection-ports">' +
        '<label class="flow-control">Leave ' + escText(selectedConnection.parent.text || 'box') + '<select class="flow-select" onchange="moveSelectedFlowConnection(\'fromSide\',this.value)">' + flowPortOptionHtml(selectedConnection.branch.fromSide||'') + '</select></label>' +
        '<label class="flow-control">Enter ' + escText(selectedConnection.target.text || 'box') + '<select class="flow-select" onchange="moveSelectedFlowConnection(\'toSide\',this.value)">' + flowPortOptionHtml(selectedConnection.branch.toSide||'') + '</select></label>' +
      '</div><small>Choose a side to anchor this line there. Other lines keep their own connections.</small></details>' +
      '<div class="flow-action-group">' +
        (siblings.length===2 ? '<button class="flow-tool-btn" onclick="swapSelectedFlowBranches()">Swap destinations</button>' : '') +
        (siblings.length>2&&branchIndex>0 ? '<button class="flow-tool-btn" onclick="swapSelectedFlowBranches(\'left\')">Swap with left destination</button>' : '') +
        (siblings.length>2&&branchIndex<siblings.length-1 ? '<button class="flow-tool-btn" onclick="swapSelectedFlowBranches(\'right\')">Swap with right destination</button>' : '') +
        (siblings.filter(function(branch){return String(branch.label||'').trim().toLowerCase()===String(arrowLabel).trim().toLowerCase();}).length>1 ? '<button class="flow-tool-btn" onclick="forkSelectedFlowLabel()">Fork matching '+escText(arrowLabel)+' lines</button>' : '') +
        '<button class="flow-tool-btn" onclick="insertFlowBox(\'arrow\')">Insert box here</button>' +
        '<button class="flow-tool-btn" onclick="deleteSelectedFlowConnectionLine()">Delete line</button>' +
        '<button class="flow-tool-btn" onclick="clearFlowConnectionSelection()">Cancel</button>' +
      '</div>';
    return;
  }
  const node = getFlowSelectedNode(data);
  if (!node) { panel.innerHTML = ''; return; }
  const branchCount = (node.branches || []).filter(function(branch){return data.nodes[branch.to];}).length;
  const shapeValues = ['step','question','terminal'];
  const shapeLabels = ['Step','Question','Oval'];
  const addLabels = ['Next','Yes','No','Negative','Positive',''];
  const addLabelNames = ['Next','Yes','No','Negative','Positive','No label'];
  const fontValues = FLOW_FONT_OPTIONS.map(function(option){ return option.id; });
  const fontLabels = FLOW_FONT_OPTIONS.map(function(option){ return option.label; });
  panel.innerHTML =
    '<div class="flow-selected-title">Current selected<strong>' + escText(node.text || 'New step') + '</strong></div>' +
    '<label class="flow-control">Chart font<select class="flow-select" id="flowFontSelect" onchange="setFlowchartFont(this.value)">' + flowOptionHtml(fontValues, fontLabels, normalizeFlowFont(data.font)) + '</select></label>' +
    '<label class="flow-control">Shape<select class="flow-select" id="flowShapeSelect" onchange="setSelectedFlowNodeShape(this.value)">' + flowOptionHtml(shapeValues, shapeLabels, node.type==='plain'?'step':normalizeFlowNodeType(node.type)) + '</select></label>' +
    '<label class="flow-control">Fill<select class="flow-select" id="flowFillSelect" onchange="setSelectedFlowNodeFill(this.value)">' + flowOptionHtml(FLOW_FILL_COLORS, FLOW_COLOR_NAMES, normalizeFlowFillColor(node.fillColor)) + '</select></label>' +
    '<label class="flow-control">Border<select class="flow-select" id="flowBorderSelect" onchange="setSelectedFlowNodeBorder(this.value)">' + flowOptionHtml(FLOW_BORDER_COLORS, FLOW_COLOR_NAMES, normalizeFlowBorderColor(node.borderColor)) + '</select></label>' +
    '<label class="flow-control">Note<select class="flow-select" id="flowNoteColorSelect" onchange="setSelectedFlowNodeNoteColor(this.value)">' + flowOptionHtml(FLOW_NOTE_COLORS, FLOW_COLOR_NAMES, normalizeFlowNoteColor(node.noteColor)) + '</select></label>' +
    '<label class="flow-control">Branch<select class="flow-select" id="flowAddLabel">' + flowOptionHtml(addLabels, addLabelNames, 'Next') + '</select></label>' +
    '<label class="flow-control">New<select class="flow-select" id="flowAddShape">' + flowOptionHtml(shapeValues, shapeLabels, 'step') + '</select></label>' +
    '<div class="flow-action-group">' +
      '<button class="flow-tool-btn primary" onclick="addFlowBranchToSelected()">Add branch</button>' +
      (branchCount===2 ? '<button class="flow-tool-btn" onclick="swapSelectedFlowBranches()">Swap branch destinations</button>' : '') +
      (branchCount>2 ? '<button class="flow-tool-btn" onclick="swapSelectedFlowBranches()">Reverse branch destinations</button>' : '') +
      (Object.values((node.branches||[]).reduce(function(groups,branch){var label=String(branch.label||'').trim().toLowerCase();if(label&&label!=='next')groups[label]=(groups[label]||0)+1;return groups;},{})).some(function(count){return count>1;}) ? '<button class="flow-tool-btn" onclick="forkSelectedFlowLabel()">Fork matching answer lines</button>' : '') +
      '<button class="flow-tool-btn" onclick="insertFlowBox(\'before\')">Insert before</button>' +
      '<button class="flow-tool-btn" onclick="insertFlowBox(\'after\')">Insert after</button>' +
      '<button class="flow-tool-btn" onclick="duplicateSelectedFlowNode()">Duplicate box</button>' +
      (node.id === data.rootId ? '' : '<button class="flow-tool-btn danger" onclick="deleteSelectedFlowNode()">Delete selected box</button>') +
      '<label class="flow-control">Connect to<select class="flow-select" id="flowConnectTarget">' + Object.values(data.nodes).filter(function(n){return n.id!==node.id;}).map(function(n){return '<option value="'+escAttr(n.id)+'">'+escText(n.text||'Box')+'</option>';}).join('') + '</select></label>' +
      '<button class="flow-tool-btn" onclick="connectFlowNodes(flowSelectedNodeId,document.getElementById(\'flowConnectTarget\').value)">Connect</button>' +
      '<button class="flow-tool-btn" onclick="addFlowNodeNoteToSelected()">Note</button>' +
      '<button class="flow-tool-btn" onclick="removeSelectedFlowNodeNote()">No note</button>' +
    '</div>';
}

function chooseSelectedArrowLabel(value){
  if(value==='custom'){
    var input=document.getElementById('flowCustomArrowLabel');
    if(input)input.focus();
    return;
  }
  setSelectedArrowLabel(value);
}
function setSelectedArrowLabel(value){
  var c=getFlowSelectedConnection(getFlowchartData());
  if(!c)return;
  updateFlowBranchLabel(c.parent.id,c.branch.id,value);
  drawFlowLinkLines(getFlowchartData());
  renderFlowSelectionPanel(getFlowchartData());
}
function forkSelectedFlowLabel(){
  if(!isAdmin)return;
  const data=getFlowchartData(),node=flowSelectedLink?data.nodes[flowSelectedLink.from]:data.nodes[flowSelectedNodeId];
  if(!node)return;
  const chosen=flowSelectedLink&&(node.branches||[]).find(function(branch){return branch.id===flowSelectedLink.branchId;});
  const counts={};(node.branches||[]).forEach(function(branch){const label=String(branch.label||'').trim().toLowerCase();if(label&&label!=='next')counts[label]=(counts[label]||0)+1;});
  const label=chosen?String(chosen.label||'').trim().toLowerCase():Object.keys(counts).find(function(key){return counts[key]>1;});
  if(!label||counts[label]<2){showToast('Add two or more lines with the same answer to fork them.',true);return;}
  let changed=false;
  (node.branches||[]).forEach(function(branch){if(String(branch.label||'').trim().toLowerCase()===label){if(branch.fromSide||branch.toSide)changed=true;delete branch.fromSide;delete branch.toSide;}});
  data.positions=captureFlowPositions(data);data.positionsLocked=true;
  saveFlowchartData(data,true);
  showToast((changed?'Manual ports cleared. ':'')+'Matching '+label+' lines now share a fork. Undo is available.');
}
function moveSelectedFlowConnection(endpoint,side){
  if(!isAdmin || !['fromSide','toSide'].includes(endpoint))return;
  const data=getFlowchartData(),connection=getFlowSelectedConnection(data);
  if(!connection)return;
  if(!['top','left','bottom','right'].includes(side))return;
  connection.branch[endpoint]=side;
  saveFlowchartData(data,true);
  const details=document.querySelector('#flowSelectionPanel .flow-connection-move');
  if(details)details.open=true;
}
function captureFlowPositions(data) {
  const positions=Object.assign({},data.positions||{});
  document.querySelectorAll('#flowStage > .flow-node-wrap').forEach(function(wrap){
    const node=wrap.querySelector('[data-flow-node-id]');
    if(node&&data.nodes[node.dataset.flowNodeId])positions[node.dataset.flowNodeId]={x:parseFloat(wrap.style.left)||0,y:parseFloat(wrap.style.top)||0};
  });
  return positions;
}
function placeNewFlowBox(data,newId,anchorId){
  const positions=captureFlowPositions(data),anchor=positions[anchorId]||{x:50,y:50};
  const wraps=Array.from(document.querySelectorAll('#flowStage > .flow-node-wrap'));
  const sizes={};
  wraps.forEach(function(wrap){
    const node=wrap.querySelector('[data-flow-node-id]');
    if(node)sizes[node.dataset.flowNodeId]={w:Math.max(wrap.offsetWidth,220),h:Math.max(wrap.offsetHeight,64)};
  });
  const own=sizes[anchorId]||{w:260,h:80},newSize={w:260,h:80};
  const occupied=Object.keys(positions).filter(function(id){return id!==newId;});
  const base={x:Math.max(20,anchor.x+(own.w-newSize.w)/2),y:anchor.y+own.h+85};
  let chosen=null;
  for(let row=0;row<30&&!chosen;row++){
    for(const lane of [0,-1,1,-2,2,-3,3]){
      const candidate={x:Math.max(20,base.x+lane*300),y:base.y+row*140};
      const overlap=occupied.some(function(id){
        const p=positions[id],size=sizes[id]||newSize;
        return candidate.x<p.x+size.w+25&&candidate.x+newSize.w+25>p.x&&candidate.y<p.y+size.h+45&&candidate.y+newSize.h+45>p.y;
      });
      if(!overlap){chosen=candidate;break;}
    }
  }
  positions[newId]=chosen||base;
  data.positions=positions;
  data.positionsLocked=true;
}
function bringConnectedFlowBoxesCloser(data,firstId,secondId){
  const positions=captureFlowPositions(data);
  const first=positions[firstId],second=positions[secondId];
  if(!first||!second)return false;
  const sizes={};
  document.querySelectorAll('#flowStage > .flow-node-wrap').forEach(function(wrap){
    const node=wrap.querySelector('[data-flow-node-id]');
    if(node)sizes[node.dataset.flowNodeId]={w:Math.max(wrap.offsetWidth,220),h:Math.max(wrap.offsetHeight,64)};
  });
  const upperId=first.y<=second.y?firstId:secondId;
  const lowerId=upperId===firstId?secondId:firstId;
  const upper=positions[upperId],lower=positions[lowerId];
  const upperSize=sizes[upperId]||{w:260,h:80},lowerSize=sizes[lowerId]||{w:260,h:80};
  const desiredY=upper.y+upperSize.h+84;
  if(lower.y<=desiredY+32)return false;
  const centeredX=Math.max(20,upper.x+(upperSize.w-lowerSize.w)/2);
  const otherIds=Object.keys(positions).filter(function(id){return id!==lowerId;});
  let chosen=null;
  for(let y=desiredY;y<lower.y-20&&!chosen;y+=28){
    for(const offset of [0,-48,48,-96,96,-160,160,-260,260]){
      const x=Math.max(20,centeredX+offset);
      const blocked=otherIds.some(function(id){
        const p=positions[id],size=sizes[id]||{w:260,h:80};
        return x<p.x+size.w+24&&x+lowerSize.w+24>p.x&&y<p.y+size.h+45&&y+lowerSize.h+45>p.y;
      });
      if(!blocked){chosen={x:x,y:y};break;}
    }
  }
  if(!chosen)return false;
  positions[lowerId]=chosen;
  data.positions=positions;
  data.positionsLocked=true;
  return true;
}
function updateFlowManualControls(data) {
  const toggle=document.getElementById('flowManualModeBtn'),reset=document.getElementById('flowAutoLayoutBtn');
  if(toggle){toggle.textContent=flowManualMode?'✋ Done moving':'✋ Move Mode';toggle.setAttribute('aria-pressed',String(flowManualMode));}
  if(reset)reset.hidden=false;
}
function toggleFlowManualMode() {
  if(!isAdmin)return;
  if(!flowManualMode){const data=getFlowchartData();data.positions=captureFlowPositions(data);data.positionsLocked=true;saveFlowchartData(data,false);}
  flowManualMode=!flowManualMode;
  renderFlowchart();
  showToast(flowManualMode?'Drag any box to place it. Its position saves when released.':'Box positions saved');
}
function autoArrangeFlowchart() {
  if(!isAdmin)return;
  const data=getFlowchartData();
  flowManualMode=false;
  saveAutoArrangedFlowchart(data);
  showToast('Boxes auto arranged in downward rows. Undo is available.');
}
function saveAutoArrangedFlowchart(data){
  data.positions={};data.positionsLocked=false;data.manualPositions=false;
  saveFlowchartData(data,true);
  const arranged=getFlowchartData();arranged.positions=captureFlowPositions(arranged);arranged.positionsLocked=true;
  storeFlowchartData(arranged);scheduleSave();
}
function startFlowNodeMove(event,id) {
  if(!isAdmin||!flowManualMode||event.button!==0)return;
  if(event.currentTarget.classList.contains('flow-node')&&event.target.closest('button'))return;
  event.preventDefault();event.stopPropagation();
  const preview=document.getElementById('flowchartPreview'),stage=document.getElementById('flowStage');
  const node=Array.from(stage.querySelectorAll('[data-flow-node-id]')).find(function(el){return el.dataset.flowNodeId===id;});
  const wrap=node&&node.closest('.flow-node-wrap');if(!wrap)return;
  const initial={x:parseFloat(wrap.style.left)||0,y:parseFloat(wrap.style.top)||0};
  const pointerScale=wrap.getBoundingClientRect().width/Math.max(wrap.offsetWidth,1)||1;
  const stageZoom=parseFloat(getComputedStyle(stage).zoom)||1;
  const pointer={x:event.clientX,y:event.clientY};
  const handle=event.currentTarget;handle.setPointerCapture(event.pointerId);
  const graph=getFlowchartData(),linked=new Set();
  Object.keys(graph.nodes).forEach(function(from){(graph.nodes[from].branches||[]).forEach(function(branch){if(from===id)linked.add(branch.to);if(branch.to===id)linked.add(from);});});
  const others=Array.from(stage.querySelectorAll(':scope > .flow-node-wrap')).filter(function(other){return other!==wrap;});
  const verticalGuide=document.createElement('div'),horizontalGuide=document.createElement('div');
  verticalGuide.className='flow-snap-guide vertical';horizontalGuide.className='flow-snap-guide horizontal';
  verticalGuide.hidden=true;horizontalGuide.hidden=true;stage.append(verticalGuide,horizontalGuide);
  let moved=false,frame=0;
  function refresh(){frame=0;const width=Math.max(parseFloat(stage.style.width)||0,parseFloat(wrap.style.left)+wrap.offsetWidth+50),height=Math.max(parseFloat(stage.style.height)||0,parseFloat(wrap.style.top)+wrap.offsetHeight+50);stage.style.width=width+'px';stage.style.height=height+'px';preview.style.width=width*stageZoom+'px';preview.style.height=height*stageZoom+'px';flowLinkClickTargets=routeBloodBankFlow(preview);updateFlowRouteFocus(preview);}
  function snapAxis(raw,size,axis){
    const grid=32,candidates=[];
    [0,size].forEach(function(edge){const value=Math.round((raw+edge)/grid)*grid-edge;candidates.push({value:value,distance:Math.abs(value-raw),kind:'grid',priority:0});});
    others.forEach(function(other){
      const el=other.querySelector('[data-flow-node-id]');if(!el)return;
      const peerId=el.dataset.flowNodeId,position=parseFloat(other.style[axis==='x'?'left':'top'])||0,extent=axis==='x'?other.offsetWidth:other.offsetHeight;
      const anchors=[0,extent/2,extent],ownAnchors=[0,size/2,size];
      anchors.forEach(function(anchor,index){
        const value=position+anchor-ownAnchors[index],distance=Math.abs(value-raw);
        const connectedCenter=axis==='x'&&linked.has(peerId)&&index===1;
        candidates.push({value:value,distance:distance,kind:connectedCenter?'connected':'box',priority:connectedCenter?2:1,guide:position+anchor});
      });
    });
    const allowed=candidates.filter(function(item){return item.value>=0&&item.distance<=(item.kind==='connected'?22:item.kind==='box'?12:9);});
    allowed.sort(function(a,b){return b.priority-a.priority||a.distance-b.distance;});
    return allowed[0]||{value:Math.max(0,raw),kind:'none'};
  }
  function move(e){
    const rawX=Math.max(0,initial.x+(e.clientX-pointer.x)/pointerScale),rawY=Math.max(0,initial.y+(e.clientY-pointer.y)/pointerScale);
    const snappedX=snapAxis(rawX,wrap.offsetWidth,'x'),snappedY=snapAxis(rawY,wrap.offsetHeight,'y');
    const x=snappedX.value,y=snappedY.value;
    moved=moved||Math.abs(x-initial.x)>2||Math.abs(y-initial.y)>2;
    wrap.style.left=x+'px';wrap.style.top=y+'px';
    verticalGuide.hidden=!snappedX.guide;horizontalGuide.hidden=!snappedY.guide;
    if(snappedX.guide)verticalGuide.style.left=snappedX.guide+'px';
    if(snappedY.guide)horizontalGuide.style.top=snappedY.guide+'px';
    if(!frame)frame=requestAnimationFrame(refresh);
  }
  function finish(cancelled){
    handle.removeEventListener('pointermove',move);handle.removeEventListener('pointerup',finish);handle.removeEventListener('pointercancel',cancel);
    verticalGuide.remove();horizontalGuide.remove();
    if(frame)cancelAnimationFrame(frame);
    if(cancelled===true){wrap.style.left=initial.x+'px';wrap.style.top=initial.y+'px';refresh();return;}
    if(!moved){refresh();return;}
    const rect=wrap.getBoundingClientRect(),pad=8*pointerScale;
    const overlap=Array.from(stage.querySelectorAll(':scope > .flow-node-wrap')).some(function(other){
      if(other===wrap)return false;
      const r=other.getBoundingClientRect();return rect.left<r.right+pad&&rect.right>r.left-pad&&rect.top<r.bottom+pad&&rect.bottom>r.top-pad;
    });
    if(overlap){wrap.style.left=initial.x+'px';wrap.style.top=initial.y+'px';refresh();showToast('Boxes cannot overlap. Move this box to an open space.',true);return;}
    const data=getFlowchartData();data.positions=captureFlowPositions(data);data.positionsLocked=true;data.manualPositions=true;
    saveFlowchartData(data,true);showToast('Box position saved. Undo is available.');
  }
  function cancel(){finish(true);}
  handle.addEventListener('pointermove',move);handle.addEventListener('pointerup',finish);handle.addEventListener('pointercancel',cancel);
}
function rearrangeFlowBranchSubtrees(data,parentId,oldOrder,before) {
  const parent=before[parentId];if(!parent)return before;
  const slots=oldOrder.map(function(branch){return before[branch.to]&&before[branch.to].x;});
  const shifts={},parents={},owned={};
  Object.keys(data.nodes).forEach(function(id){(data.nodes[id].branches||[]).forEach(function(branch){(parents[branch.to]||(parents[branch.to]=[])).push(id);});});
  data.nodes[parentId].branches.forEach(function(branch,index){
    const start=before[branch.to];if(!start||!Number.isFinite(slots[index]))return;
    const delta=slots[index]-start.x,seen={};
    function visit(id){
      if(seen[id]||!data.nodes[id]||!before[id]||before[id].y<=parent.y)return;
      seen[id]=true;owned[id]=true;(shifts[id]||(shifts[id]=[])).push(delta);
      (data.nodes[id].branches||[]).forEach(function(child){visit(child.to);});
    }
    visit(branch.to);
  });
  const positions={};
  Object.keys(before).forEach(function(id){positions[id]={x:before[id].x,y:before[id].y};});
  Object.keys(shifts).forEach(function(id){
    const values=shifts[id].slice();
    if((parents[id]||[]).some(function(p){return p!==parentId&&!owned[p];}))values.push(0);
    positions[id].x=Math.max(0,before[id].x+values.reduce(function(sum,value){return sum+value;},0)/values.length);
  });
  // Keep the chosen parent and every row above it fixed. Spread only lower
  // rows, carrying each branch's descendants into its new column.
  const widths={},heights={};document.querySelectorAll('#flowStage > .flow-node-wrap').forEach(function(wrap){
    const el=wrap.querySelector('[data-flow-node-id]');if(el){widths[el.dataset.flowNodeId]=Math.max(wrap.offsetWidth,230);heights[el.dataset.flowNodeId]=Math.max(wrap.offsetHeight,62);}
  });
  const rowKeys=[...new Set(Object.keys(positions).filter(function(id){return before[id].y>parent.y;}).map(function(id){return before[id].y.toFixed(1);}))].sort(function(a,b){return Number(a)-Number(b);});
  let extraY=0,previousBottom=Math.max.apply(null,Object.keys(before).filter(function(id){return Math.abs(before[id].y-parent.y)<1;}).map(function(id){return before[id].y+(heights[id]||62);}));
  rowKeys.forEach(function(key){
    const row=Object.keys(positions).filter(function(id){return before[id].y.toFixed(1)===key;});
    const merge=row.some(function(id){return (parents[id]||[]).length>1;});
    const clearance=merge?90:62;
    if(Number(key)+extraY<previousBottom+clearance)extraY+=previousBottom+clearance-(Number(key)+extraY);
    row.sort(function(a,b){return positions[a].x-positions[b].x||before[a].x-before[b].x;});
    let right=-Infinity;
    row.forEach(function(id){
      positions[id].x=Math.max(0,positions[id].x,right+20);
      positions[id].y=before[id].y+extraY;
      right=positions[id].x+(widths[id]||240);
    });
    previousBottom=Math.max.apply(null,row.map(function(id){return positions[id].y+(heights[id]||62);}));
  });
  return positions;
}
function swapSelectedFlowBranches(direction) {
  if (!isAdmin) return;
  const data = getFlowchartData();
  const id = flowSelectedLink ? flowSelectedLink.from : flowSelectedNodeId;
  const node = id && data.nodes[id];
  if (!node || (node.branches || []).filter(function(branch){return data.nodes[branch.to];}).length < 2) return;
  const before=captureFlowPositions(data);
  if (flowSelectedLink && direction) {
    const index=node.branches.findIndex(function(branch){return branch.id===flowSelectedLink.branchId;});
    const other=index+(direction==='left'?-1:1);
    if (index<0||other<0||other>=node.branches.length) return;
    const target=node.branches[index].to;node.branches[index].to=node.branches[other].to;node.branches[other].to=target;
  } else {
    const targets=node.branches.map(function(branch){return branch.to;}).reverse();
    node.branches.forEach(function(branch,index){branch.to=targets[index];});
  }
  data.positions=before;
  data.positionsLocked=true;
  saveFlowchartData(data, true);
  showToast('Branch destinations swapped; boxes stayed in place. Undo is available.');
}
function selectFlowNode(id) {
  if (!isAdmin) return;
  const data = getFlowchartData();
  if (!data.nodes[id]) return;
  flowSelectedLink = null;
  flowSelectedNodeId = id;
  document.querySelectorAll('#flowchartPreview .flow-node').forEach(function(el){ el.classList.remove('selected'); });
  const active = document.querySelector('[data-flow-node-id="' + id + '"]');
  if (active) active.classList.add('selected');
  const preview=document.getElementById('flowchartPreview');
  if (preview) preview.dataset.tracePinned=id;
  renderFlowSelectionPanel(data);
  drawFlowLinkLines(data);
}

function setFlowchartFont(font) {
  if (!isAdmin) return;
  const data = getFlowchartData();
  data.font = normalizeFlowFont(font);
  saveFlowchartData(data, true);
}

function startFlowConnectDrag(event, id) {
  if (!isAdmin) return;
  flowConnectFromId = id;
  flowDragJustEnded = false;
  flowSelectedNodeId = id;
  if (event && event.dataTransfer) {
    event.dataTransfer.effectAllowed = 'link';
    event.dataTransfer.setData('text/plain', id);
  }
  document.body.classList.add('flow-connecting');
  selectFlowNode(id);
}

function endFlowConnectDrag() {
  flowConnectFromId = null;
  document.body.classList.remove('flow-connecting');
  document.querySelectorAll('#flowchartPreview .flow-node.connect-target').forEach(function(el){ el.classList.remove('connect-target'); });
  flowDragJustEnded = true;
  setTimeout(function(){ flowDragJustEnded = false; }, 160);
}

function allowFlowConnectDrop(event, targetId) {
  if (!isAdmin || !flowConnectFromId || flowConnectFromId === targetId) return;
  if (event) {
    event.preventDefault();
    if (event.dataTransfer) event.dataTransfer.dropEffect = 'link';
  }
  document.querySelectorAll('#flowchartPreview .flow-node.connect-target').forEach(function(el){ el.classList.remove('connect-target'); });
  const target = document.querySelector('[data-flow-node-id="' + targetId + '"]');
  if (target) target.classList.add('connect-target');
}

function clearFlowConnectTarget(event) {
  const el = event && event.currentTarget;
  if (el) el.classList.remove('connect-target');
}

function dropFlowConnect(event, targetId) {
  if (event) event.preventDefault();
  const sourceId = flowConnectFromId || (event && event.dataTransfer && event.dataTransfer.getData('text/plain'));
  endFlowConnectDrag();
  connectFlowNodes(sourceId, targetId);
}

function handleFlowPlusClick(id) {
  if (flowDragJustEnded) return;
  addFlowBranch(id, 'Next', 'step');
}

function updateFlowNodeText(id, value) {
  if (!isAdmin) return;
  const data = getFlowchartData();
  if (!data.nodes[id]) return;
  data.nodes[id].text = String(value || '').trim();
  saveFlowchartData(data, false);
  drawFlowLinkLines(data);
  if (id === flowSelectedNodeId) renderFlowSelectionPanel(data);
}

function updateFlowBranchLabel(parentId, branchId, value) {
  if (!isAdmin) return;
  const data = getFlowchartData();
  const branch = getFlowBranch(data, parentId, branchId);
  if (!branch) return;
  branch.label = String(value == null ? 'Next' : value).trim();
  saveFlowchartData(data, false);
}

function setFlowNodeType(id, type) {
  if (!isAdmin) return;
  const data = getFlowchartData();
  if (!data.nodes[id]) return;
  data.nodes[id].type = normalizeFlowNodeType(type);
  saveFlowchartData(data, true);
}

function setSelectedFlowNodeShape(type) {
  const node = getFlowSelectedNode();
  if (node) setFlowNodeType(node.id, type);
}

function setSelectedFlowNodeFill(color) {
  if (!isAdmin) return;
  const data = getFlowchartData();
  const node = getFlowSelectedNode(data);
  if (!node) return;
  data.nodes[node.id].fillColor = normalizeFlowFillColor(color);
  saveFlowchartData(data, true);
}

function setSelectedFlowNodeBorder(color) {
  if (!isAdmin) return;
  const data = getFlowchartData();
  const node = getFlowSelectedNode(data);
  if (!node) return;
  data.nodes[node.id].borderColor = normalizeFlowBorderColor(color);
  saveFlowchartData(data, true);
}

function addFlowNodeNote(id) {
  if (!isAdmin) return;
  const data = getFlowchartData();
  if (!data.nodes[id]) return;
  data.nodes[id].noteOpen = true;
  data.nodes[id].noteColor = normalizeFlowNoteColor(data.nodes[id].noteColor);
  saveFlowchartData(data, true);
  setTimeout(function() {
    const note = document.querySelector('[data-flow-note-id="' + id + '"]');
    if (note) note.focus();
  }, 50);
}

function addFlowNodeNoteToSelected() {
  const node = getFlowSelectedNode();
  if (node) addFlowNodeNote(node.id);
}

function updateFlowNodeNote(id, value) {
  if (!isAdmin) return;
  const data = getFlowchartData();
  if (!data.nodes[id]) return;
  data.nodes[id].note = String(value || '').trim();
  data.nodes[id].noteOpen = true;
  data.nodes[id].noteColor = normalizeFlowNoteColor(data.nodes[id].noteColor);
  saveFlowchartData(data, false);
}

function setFlowNodeNoteColor(id, color) {
  if (!isAdmin) return;
  const data = getFlowchartData();
  if (!data.nodes[id]) return;
  data.nodes[id].noteOpen = true;
  data.nodes[id].noteColor = normalizeFlowNoteColor(color);
  saveFlowchartData(data, true);
}

function setSelectedFlowNodeNoteColor(color) {
  const node = getFlowSelectedNode();
  if (node) setFlowNodeNoteColor(node.id, color);
}

function removeFlowNodeNote(id) {
  if (!isAdmin) return;
  const data = getFlowchartData();
  if (!data.nodes[id]) return;
  data.nodes[id].note = '';
  data.nodes[id].noteOpen = false;
  data.nodes[id].noteColor = FLOW_DEFAULT_NOTE_COLOR;
  saveFlowchartData(data, true);
}

function removeSelectedFlowNodeNote() {
  const node = getFlowSelectedNode();
  if (node) removeFlowNodeNote(node.id);
}

function addFlowBranch(parentId, label, childType) {
  if (!isAdmin) { showToast('Unlock admin first', true); return; }
  const data = getFlowchartData();
  const parent = data.nodes[parentId];
  if (!parent) return;
  if (/^(yes|no)$/i.test(label || '')) parent.type = 'question';
  const childId = flowId('node');
  data.nodes[childId] = {
    id: childId,
    type: normalizeFlowNodeType(childType),
    text: normalizeFlowNodeType(childType) === 'question' ? 'New question?' : 'New step',
    fillColor: FLOW_FILL_COLORS[0],
    borderColor: FLOW_BORDER_COLORS[0],
    note: '',
    noteOpen: false,
    noteColor: FLOW_DEFAULT_NOTE_COLOR,
    branches: []
  };
  parent.branches.push({id:flowId('branch'), label:label == null ? 'Next' : label, to:childId});
  if(data.manualPositions)placeNewFlowBox(data,childId,parentId);
  flowSelectedNodeId = childId;
  if(data.manualPositions)saveFlowchartData(data,true);else saveAutoArrangedFlowchart(data);
}

function connectFlowNodes(parentId, targetId) {
  if (!isAdmin || !parentId || !targetId || parentId === targetId) return;
  const data = getFlowchartData();
  const parent = data.nodes[parentId];
  const target = data.nodes[targetId];
  if (!parent || !target) return;
  if (parent.branches.some(function(branch){ return branch.to === targetId; })) {
    showToast('Those boxes are already connected', true);
    return;
  }
  const labelEl = document.getElementById('flowAddLabel');
  const label = labelEl ? labelEl.value : 'Next';
  data.positions=captureFlowPositions(data);
  data.positionsLocked=true;
  if (/^(yes|no|negative|positive)$/i.test(label || '')) parent.type = 'question';
  parent.branches.push({id:flowId('branch'), label:label == null ? 'Next' : label, to:targetId});
  flowSelectedNodeId = targetId;
  if(data.manualPositions){
    const moved=bringConnectedFlowBoxesCloser(data,parentId,targetId);
    saveFlowchartData(data,true);
    showToast(moved?'Connected; the lower box moved closer. Use Move Mode to fine tune.':'Boxes connected. Use Move Mode to place them exactly.');
  }else{
    saveAutoArrangedFlowchart(data);
    showToast('Connected and auto arranged. Use Move Mode to fine tune.');
  }
}

function insertFlowBox(position) {
  if (!isAdmin) return;
  const data=getFlowchartData(),selected=getFlowSelectedNode(data),link=getFlowSelectedConnection(data);
  if (position==='arrow' ? !link : !selected) return;
  const id=flowId('node'),node={id:id,type:'step',text:'New step',branches:[]};
  const edge=function(to){return {id:flowId('branch'),label:'Next',to:to};};
  if(position==='arrow') {node.branches=[edge(link.branch.to)];link.branch.to=id;}
  else if(position==='before') {
    Object.values(data.nodes).forEach(function(n){n.branches.forEach(function(b){if(b.to===selected.id)b.to=id;});});
    node.branches=[edge(selected.id)];if(data.rootId===selected.id)data.rootId=id;
  } else {node.branches=selected.branches;selected.branches=[edge(id)];}
  data.nodes[id]=node;
  if(data.manualPositions)placeNewFlowBox(data,id,position==='arrow'?link.parent.id:selected.id);
  flowSelectedLink=null;flowSelectedNodeId=id;
  if(data.manualPositions)saveFlowchartData(data,true);else saveAutoArrangedFlowchart(data);
}

function duplicateSelectedFlowNode() {
  if (!isAdmin) return;
  const data=getFlowchartData(),selected=getFlowSelectedNode(data);
  if (!selected) return;
  const id=flowId('node'),copy=JSON.parse(JSON.stringify(selected));
  copy.id=id;
  copy.branches=[];
  data.nodes[id]=copy;
  let parent=null,branchIndex=-1;
  Object.values(data.nodes).some(function(node){
    if(node.id===id)return false;
    const index=(node.branches||[]).findIndex(function(branch){return branch.to===selected.id;});
    if(index<0)return false;
    parent=node;branchIndex=index;return true;
  });
  if(parent){
    const original=parent.branches[branchIndex];
    parent.branches.splice(branchIndex+1,0,{id:flowId('branch'),label:original.label == null ? 'Next' : original.label,to:id});
  }else if(selected.id===data.rootId){
    selected.branches.push({id:flowId('branch'),label:'Next',to:id});
  }
  if(data.manualPositions)placeNewFlowBox(data,id,parent?parent.id:selected.id);
  flowSelectedLink=null;
  flowSelectedNodeId=id;
  if(data.manualPositions)saveFlowchartData(data,true);else saveAutoArrangedFlowchart(data);
}

function addFlowBranchToSelected() {
  const node = getFlowSelectedNode();
  if (!node) return;
  const label = document.getElementById('flowAddLabel');
  const shape = document.getElementById('flowAddShape');
  addFlowBranch(node.id, label ? label.value : 'Next', shape ? shape.value : 'step');
}

function getFlowBranch(data, parentId, branchId) {
  const parent = data.nodes[parentId];
  if (!parent) return null;
  return parent.branches.find(function(branch){ return branch.id === branchId; }) || null;
}

function deleteFlowBranch(parentId, branchId) {
  if (!isAdmin) return;
  const data = getFlowchartData();
  const parent = data.nodes[parentId];
  if (!parent) return;
  parent.branches = parent.branches.filter(function(branch){ return branch.id !== branchId; });
  pruneUnreachableFlowNodes(data);
  saveFlowchartData(data, true);
}

function selectFlowConnectionLine(parentId, branchId) {
  if (window.event) window.event.stopPropagation();
  if (!isAdmin || !parentId || !branchId) return;
  const data = getFlowchartData();
  const parent = data.nodes[parentId];
  if (!parent || !parent.branches.some(function(branch){ return branch.id === branchId; })) return;
  flowSelectedLink = {from:parentId, branchId:branchId};
  flowSelectedNodeId = null;
  const preview=document.getElementById('flowchartPreview');
  if (preview) delete preview.dataset.tracePinned;
  renderFlowSelectionPanel(data);
  drawFlowLinkLines(data);
}

function clearFlowConnectionSelection() {
  flowSelectedLink = null;
  flowSelectedNodeId = null;
  renderFlowchart();
}

function deleteFlowConnectionLine(parentId, branchId) {
  if (window.event) window.event.stopPropagation();
  if (!isAdmin || !parentId || !branchId) return;
  const data = getFlowchartData();
  const parent = data.nodes[parentId];
  if (!parent) return;
  const before = parent.branches.length;
  parent.branches = parent.branches.filter(function(branch){ return branch.id !== branchId; });
  if (parent.branches.length === before) return;
  flowSelectedLink = null;
  saveFlowchartData(data, true);
  showToast('Connection line deleted');
}

function deleteSelectedFlowConnectionLine() {
  if (!flowSelectedLink) return;
  deleteFlowConnectionLine(flowSelectedLink.from, flowSelectedLink.branchId);
}

function deleteFlowNode(id) {
  if (!isAdmin) return;
  const data = getFlowchartData();
  if (id === data.rootId) return;
  const deleted = data.nodes[id];
  if (!deleted) return;
  const outgoing = (deleted.branches || []).map(function(branch) {
    return {label:branch.label || 'Next', to:branch.to};
  }).filter(function(branch) {
    return branch.to && data.nodes[branch.to] && branch.to !== id;
  });
  Object.keys(data.nodes).forEach(function(nodeId) {
    if (nodeId === id) return;
    const parent = data.nodes[nodeId];
    const rebuilt = [];
    parent.branches.forEach(function(branch) {
      if (branch.to !== id) {
        rebuilt.push(branch);
        return;
      }
      outgoing.forEach(function(nextBranch) {
        const label = outgoing.length === 1 ? (branch.label || nextBranch.label || 'Next') : (nextBranch.label || 'Next');
        if (!rebuilt.some(function(existing){ return existing.to === nextBranch.to && existing.label === label; })) {
          rebuilt.push({id:flowId('branch'), label:label, to:nextBranch.to});
        }
      });
    });
    parent.branches = rebuilt;
  });
  delete data.nodes[id];
  flowSelectedNodeId = data.rootId;
  saveFlowchartData(data, true);
}

function deleteSelectedFlowNode() {
  const node = getFlowSelectedNode();
  if (node) deleteFlowNode(node.id);
}

function pruneUnreachableFlowNodes(data) {
  const seen = {};
  function visit(id) {
    if (!data.nodes[id] || seen[id]) return;
    seen[id] = true;
    data.nodes[id].branches.forEach(function(branch){ visit(branch.to); });
  }
  visit(data.rootId);
  Object.keys(data.nodes).forEach(function(id) {
    if (!seen[id]) delete data.nodes[id];
  });
}

function renderFlowNode(data, id, path, layout, parentId) {
  const node = data.nodes[id];
  if (!node) return '';
  layout = layout || buildFlowLayoutInfo(data);
  const type = normalizeFlowNodeType(node.type);
  const cls = 'flow-node ' + type + (id === data.rootId ? ' start' : '') + (id === flowSelectedNodeId ? ' selected' : '');
  const kind = type === 'question' ? 'Question' : (type === 'terminal' ? 'Oval' : 'Step');
  const editable = isAdmin && !flowManualMode ? 'contenteditable="true" spellcheck="true"' : '';
  const spaciousQuestion = type === 'question' && /positive screen\s+or\s+incompatible crossmatch/i.test(node.text || '');
  const nodeStyle = 'style="--node-fill:' + normalizeFlowFillColor(node.fillColor) + ';--node-border:' + normalizeFlowBorderColor(node.borderColor) + ';background:' + normalizeFlowFillColor(node.fillColor) + ';border-color:' + normalizeFlowBorderColor(node.borderColor) + (spaciousQuestion ? ';width:290px;min-width:290px;max-width:290px;min-height:128px' : '') + '"';
  const dropAttrs = isAdmin ? ' ondragover="allowFlowConnectDrop(event,\'' + id + '\')" ondragleave="clearFlowConnectTarget(event)" ondrop="dropFlowConnect(event,\'' + id + '\')"' : '';
  let html = '<div class="flow-node-wrap"><div class="flow-node-row"><div class="' + cls + '" data-flow-node-id="' + escAttr(id) + '" ' + nodeStyle + dropAttrs + (isAdmin ? ' onclick="selectFlowNode(\'' + id + '\')" onpointerdown="startFlowNodeMove(event,\'' + id + '\')"' : '') + '>' +
    (type==='question'?'<svg class="flow-diamond" viewBox="0 0 240 112" preserveAspectRatio="none" aria-hidden="true"><polygon points="120,2 238,56 120,110 2,56"/></svg>':'')+'<div class="flow-node-kind">' + escText(kind) + '</div>' +
    '<div class="flow-node-text flow-editable" data-placeholder="' + (type === 'question' ? 'Type a question' : 'Type a step') + '" ' + editable +
    (isAdmin ? ' oninput="updateFlowNodeText(\'' + id + '\',this.textContent)"' : '') + '>' + escText(node.text || '') + '</div>';
  if (isAdmin) {
    html += '<div class="flow-node-tools">' +
      '<button class="flow-mini-btn flow-node-plus" draggable="true" title="Click to add; drag to connect" ondragstart="startFlowConnectDrag(event,\'' + id + '\')" ondragend="endFlowConnectDrag()" onclick="event.stopPropagation();handleFlowPlusClick(\'' + id + '\')">+</button>' +
      '</div>';
  }
  html += '</div>' + renderFlowNote(id, node, false) + '</div>';
  const branches = node.branches || [];
  const visibleBranches = branches.filter(function(branch) {
    return !isFlowLinkBranch(data, id, branch, path, layout);
  });
  if (visibleBranches.length) {
    html += '<div class="flow-branches">' + visibleBranches.map(function(branch) {
      const label = branch.label || 'Next';
      const labelEditable = isAdmin ? 'contenteditable="true" spellcheck="false" oninput="updateFlowBranchLabel(\'' + id + '\',\'' + branch.id + '\',this.textContent)" onblur="renderFlowchart()"' : '';
      return '<div class="flow-branch"><div class="flow-edge-row">' +
        '<div class="flow-edge-label flow-editable ' + flowLabelClass(label) + '" data-placeholder="Label" ' + labelEditable + '>' + escText(label) + '</div>' +
        '</div>' + renderFlowNode(data, branch.to, path.concat(id), layout, id) + '</div>';
    }).join('') + '</div>';
  }
  return html + '</div>';
}

function renderFlowNote(id, node, repeated) {
  const showNote = Boolean(node.note || node.noteOpen);
  if (!showNote || repeated) return '';
  const editable = isAdmin ? 'contenteditable="true" spellcheck="true" oninput="updateFlowNodeNote(\'' + id + '\',this.textContent)"' : '';
  const color = normalizeFlowNoteColor(node.noteColor);
  let html = '<div class="flow-note-card" style="background:' + color + '">' +
    '<div class="flow-note-body flow-editable" data-flow-note-id="' + id + '" data-placeholder="Add note..." ' + editable + '>' + escText(node.note || '') + '</div>';
  return html + '</div>';
}

function parseFlowchartText(text) {
  const nodes = {};
  const order = [];
  const edges = [];
  const errors = [];
  const lines = String(text || '').split(/\r?\n/);
  function ensureNode(token) {
    const node = parseFlowNodeToken(token);
    if (!node.id) return null;
    if (!nodes[node.id]) {
      nodes[node.id] = node;
      order.push(node.id);
    } else if (node.label && node.label !== node.id) {
      nodes[node.id].label = node.label;
      if (node.shape !== 'step') nodes[node.id].shape = node.shape;
    }
    return nodes[node.id];
  }
  lines.forEach(function(raw, index) {
    let line = raw.replace(/;+\s*$/, '').trim();
    if (!line || /^%%/.test(line) || /^(flowchart|graph)\s+/i.test(line)) return;
    let m = line.match(/^(.+?)\s*-->\s*\|(.+?)\|\s*(.+)$/);
    if (!m) m = line.match(/^(.+?)\s*--\s*(.+?)\s*-->\s*(.+)$/);
    if (!m) m = line.match(/^(.+?)\s+(yes|no)\s*[-=]+>\s*(.+)$/i);
    if (!m) m = line.match(/^(.+?)\s*[-=]+>\s*(.+)$/);
    if (m) {
      const from = ensureNode(m[1]);
      const hasLabel = m.length === 4;
      const label = hasLabel ? m[2] : '';
      const to = ensureNode(hasLabel ? m[3] : m[2]);
      if (from && to) edges.push({from:from.id, to:to.id, label:String(label || '').trim()});
      return;
    }
    const solo = ensureNode(line);
    if (!solo) errors.push('Line ' + (index + 1) + ' could not be read.');
  });
  if (order.length && !edges.length) errors.push('Use arrows like A[Start] --> B{Question?} or B -- Yes --> C[Next step].');
  return {nodes:nodes, order:order, edges:edges, errors:errors};
}

function parseFlowNodeToken(token) {
  let raw = String(token || '').trim();
  raw = raw.replace(/^\s+|\s+$/g, '');
  let match = raw.match(/^([A-Za-z][\w-]*)\s*(\{\{|\(\(|\[|\{|\()([\s\S]*?)(\}\}|\)\)|\]|\}|\))$/);
  if (match) {
    return {
      id: match[1],
      label: stripFlowQuotes(match[3]),
      shape: match[2].indexOf('{') >= 0 ? 'decision' : (match[2] === '((' ? 'terminal' : 'step')
    };
  }
  if (/^[A-Za-z][\w-]*$/.test(raw)) return {id:raw, label:raw, shape:'step'};
  const label = stripFlowQuotes(raw);
  const id = flowSlug(label);
  return {id:id, label:label, shape:/\?$/.test(label) ? 'decision' : 'step'};
}

function stripFlowQuotes(value) {
  return String(value || '').trim().replace(/^["']|["']$/g, '');
}

function flowSlug(label) {
  let slug = String(label || '').toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 36);
  return slug || ('node_' + Math.random().toString(36).slice(2, 8));
}

function flowLabelClass(label) {
  const clean = String(label || '').trim().toLowerCase();
  if (clean === 'yes' || clean === 'y') return 'yes';
  if (clean === 'positive' || clean === 'pos' || clean === '+') return 'positive';
  if (clean === 'no' || clean === 'n') return 'no';
  return '';
}

