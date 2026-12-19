import {APP_NAME,MODELS,loadState,saveState,newChat,addMemory,memoryCandidate,buildMessages} from './core.mjs?v=20261219m1';
import {createLocalEngine,streamAnswer} from './engine.mjs';
import {LLAMA_FILES,LLAMA_REPO} from './llama.mjs';
import {mountTools} from './multimodal.mjs?v=20261219m1';
const $=id=>document.getElementById(id);
let storage; try{storage=window.localStorage;}catch{storage={getItem(){return null},setItem(){throw Error('Armazenamento indisponível')}}}
let state=loadState(storage);
let engine=null, modelKey=null, modelId='', loading=false, generating=false, stopped=false, streaming=null, failedChat=null, engineError='', progress=0;
let noticeTimer, localFile=null;
const active=()=>state.chats.find(c=>c.id===state.active)||state.chats[0];
const create=(tag,className,text)=>{const e=document.createElement(tag);if(className)e.className=className;if(text!==undefined)e.textContent=text;return e;};
const messageIcon='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M20 14a2 2 0 0 1-2 2H8l-4 4V6a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2Z"/></svg>';
const sun='<circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M2 12h2m16 0h2M4.9 4.9l1.4 1.4m11.4 11.4 1.4 1.4m0-14.2-1.4 1.4M6.3 17.7l-1.4 1.4"/>';
const moon='<path d="M20.7 13.3A8.7 8.7 0 0 1 10.7 3.3 9 9 0 1 0 20.7 13.3Z"/>';
function notice(text,kind='info',timeout=6500){
  clearTimeout(noticeTimer);const el=$('feedback');el.textContent=text;el.className='feedback'+(kind==='error'?' error':'');el.hidden=!text;
  if(text&&timeout)noticeTimer=setTimeout(()=>{el.hidden=true},timeout);
}
function persist(){try{saveState(storage,state);return true;}catch(e){notice('Não foi possível salvar os dados neste navegador. O chat permanece disponível nesta sessão.','error',0);return false;}}
function setTheme(){
  document.documentElement.dataset.theme=state.theme;
  const path='./logo-'+state.theme+'.svg';
  for(const img of document.querySelectorAll('.brand-mark,.hero-logo,.message-avatar'))img.src=path;
  $('themeIcon').innerHTML=state.theme==='dark'?sun:moon;
  $('theme').setAttribute('aria-label',state.theme==='dark'?'Ativar modo claro':'Ativar modo escuro');
}
function renderBrand(){
  const b=$('brandName');b.replaceChildren();
  if(state.name.toLowerCase()===APP_NAME.toLowerCase()){b.append(document.createTextNode('Lobi Project '),create('span',null,'Ai'));}
  else b.textContent=state.name;
}
function closeMenu(){$('sidebar').classList.remove('open');$('scrim').classList.remove('open');$('menu').setAttribute('aria-expanded','false')}
function openMenu(){$('sidebar').classList.add('open');$('scrim').classList.add('open');$('menu').setAttribute('aria-expanded','true')}
function setActive(id){
  if(generating){notice('Pare a resposta antes de trocar de conversa.');return;}
  state.active=id;failedChat=null;persist();closeMenu();render();
}
function createConversation(){
  if(generating){notice('Pare a resposta antes de iniciar outra conversa.');return;}
  const c=newChat();state.chats.unshift(c);state.active=c.id;failedChat=null;$('message').value='';persist();closeMenu();render();$('message').focus();
}
function deleteConversation(id){
  if(generating){notice('Pare a geração antes de apagar uma conversa.');return;}
  const c=state.chats.find(x=>x.id===id);if(!c||!confirm('Apagar a conversa "'+c.title+'"? As memórias aprendidas são gerenciadas separadamente.'))return;
  state.chats=state.chats.filter(x=>x.id!==id);
  if(!state.chats.length)state.chats.push(newChat());
  if(state.active===id)state.active=state.chats[0].id;
  failedChat=null;persist();render();
}
function renderHistory(){
  const holder=$('history');holder.replaceChildren();
  const chats=[...state.chats].sort((a,b)=>(b.updatedAt||0)-(a.updatedAt||0));
  for(const c of chats){
    const row=create('div','history-row'+(c.id===state.active?' active':''));
    const button=create('button','history-button');button.type='button';button.innerHTML=messageIcon;
    button.append(create('span',null,c.title));button.title=c.title;button.setAttribute('aria-current',c.id===state.active?'page':'false');button.onclick=()=>setActive(c.id);button.disabled=generating;
    const del=create('button','delete-chat','×');del.type='button';del.title='Apagar conversa';del.setAttribute('aria-label','Apagar '+c.title);del.onclick=()=>deleteConversation(c.id);del.disabled=generating;
    row.append(button,del);holder.append(row);
  }
  $('newChat').disabled=generating;
}
function renderMemoryBadge(){$('memoryCount').textContent=state.memories.length;$('composerInfo').textContent=(engine&&modelId.includes('Qwen')&&modelId.includes('CPU')?'Qwen 2.5 · CPU':MODELS[state.model].short||MODELS[state.model].label)+' · Memória '+(state.useMemory?'ativa':'desativada')}
function setEngineUI(){
  let text=engine?(modelId.includes('CPU')?'IA pronta · CPU':'IA pronta'):engineError?'Falha ao ativar':'IA desativada';
  if(loading)text='Carregando…';else if(generating)text='Respondendo…';
  $('statusText').textContent=text;$('statusDot').className='status-dot '+(loading?'loading':engine?'ready':engineError?'error':'');
  $('activation').hidden=!!engine||loading;
  const selected=MODELS[state.model];
  $('activationDesc').textContent=engineError?engineError:selected.label+'. '+selected.description+' Sem chave nem cobrança por mensagem. O primeiro acesso baixa os pesos.';
  $('modelStatus').title=engine?modelId:selected.label;
  $('progressTitle').textContent='Carregando '+(selected.short||selected.label);
  renderMemoryBadge();
  $('activateButton').textContent=engineError?'Tentar novamente':'Ativar IA';
  $('activateButton').disabled=loading||generating;
  $('engineProgress').hidden=!loading;
  $('send').hidden=generating;$('send').disabled=loading;
  $('stop').hidden=!generating;$('stop').disabled=stopped;
  const chat=active();
  $('retry').hidden=loading||generating||!engine||chat.messages.at(-1)?.role!=='user';
  $('unloadModel').disabled=!engine||generating||loading;
  $('modelSelect').disabled=generating||loading;
}
function renderInline(parent,text){
  // Nunca interpreta HTML de respostas: apenas negrito e código em linha via textContent.
  const chunks=text.split(/(\*\*[^*\n]+\*\*|`[^`\n]+`)/g);
  for(const chunk of chunks){
    if(chunk.startsWith('**')&&chunk.endsWith('**')&&chunk.length>4)parent.append(create('strong',null,chunk.slice(2,-2)));
    else if(chunk.startsWith('`')&&chunk.endsWith('`')&&chunk.length>2)parent.append(create('code',null,chunk.slice(1,-1)));
    else parent.append(document.createTextNode(chunk));
  }
}
function renderAnswer(el,text){
  el.replaceChildren();
  const blocks=text.split(/(```[^\n]*\n[\s\S]*?```)/g);
  for(const block of blocks){
    if(block.startsWith('```')&&block.endsWith('```')){
      const pre=create('pre'),code=create('code',null,block.slice(block.indexOf('\n')+1,-3));pre.append(code);el.append(pre);
    }else if(block){const p=create('div');renderInline(p,block);el.append(p);}
  }
}
async function copyText(text){
  try{await navigator.clipboard.writeText(text);notice('Texto copiado.');}
  catch{notice('Não foi possível copiar automaticamente. Selecione o texto e use a opção de copiar.','error');}
}
function memoryFromMessage(text){
  if(!state.useMemory){notice('Ative o uso da memória no painel Memória para aproveitar esta informação.');}
  const result=addMemory(state,text,'Salva de conversa');
  if(result.ok){persist();renderMemoryBadge();notice('Informação salva na memória.');}else notice(result.reason);
}
function msgAction(label,fn){const b=create('button','msg-action',label);b.type='button';b.onclick=fn;return b}
function messageElement(message,isStreaming=false){
  const row=create('article','message-row '+message.role);
  if(message.role==='assistant'){const img=create('img','message-avatar');img.alt='';img.src='./logo-'+state.theme+'.svg';row.append(img);}
  const body=create('div','message-body');
  body.append(create('div','message-author',message.role==='user'?'Você':state.name));
  const content=create('div','message-text');
  if(isStreaming&&!message.content){content.classList.add('loading-text');content.textContent='Gerando resposta…';}
  else if(message.role==='assistant'&&!isStreaming)renderAnswer(content,message.content);
  else content.textContent=message.content;
  if(isStreaming)content.id='streamingText';
  body.append(content);
  if(!isStreaming){
    if(message.interrupted)body.append(create('div','muted-note','Resposta interrompida.'));
    const actions=create('div','msg-actions');actions.append(msgAction('Copiar',()=>copyText(message.content)));
    if(message.role==='user'){actions.append(msgAction('Memorizar',()=>memoryFromMessage(message.content)));}
    else{actions.append(msgAction('Corrigir',()=>{$('message').value='Corrigindo: ';$('message').focus();$('message').setSelectionRange($('message').value.length,$('message').value.length);notice('Escreva a correção. Com aprendizado automático ativo, ela será salva na memória.');}));}
    body.append(actions);
  }
  row.append(body);return row;
}
function scrollBottom(force=false){
  const s=$('chatScroll');if(force||s.scrollHeight-s.scrollTop-s.clientHeight<230)s.scrollTop=s.scrollHeight;
}
function renderMessages(){
  const c=active();$('chatTitle').textContent=c.title;
  $('welcome').hidden=c.messages.length>0||streaming?.chatId===c.id;
  $('messages').hidden=!$('welcome').hidden;
  const list=$('messages');list.replaceChildren();
  for(const m of c.messages)list.append(messageElement(m));
  if(streaming&&streaming.chatId===c.id)list.append(messageElement({role:'assistant',content:streaming.content},true));
  scrollBottom(true);
}
function render(){renderBrand();renderHistory();renderMessages();setTheme();renderMemoryBadge();setEngineUI();}
function updatePartial(text){
  if(!streaming)return;streaming.content=text;
  const el=$('streamingText');if(el){el.classList.remove('loading-text');el.textContent=text;scrollBottom(false);}
}
function settings(){
  $('assistantName').value=state.name;$('mission').value=state.mission;$('modelSelect').value=state.model;
  showModelOptions();$('settingsDialog').showModal();setEngineUI();closeMenu();
}
function showModelOptions(){
  const key=$('modelSelect').value,file=LLAMA_FILES[key];
  $('modelDescription').textContent=MODELS[key].description;
  $('localModelOptions').hidden=!file;
  if(file){
    $('modelDownload').href='https://huggingface.co/'+LLAMA_REPO+'/resolve/main/'+file;
    $('fileHint').textContent='Arquivo esperado: '+file;
  }
  if(localFile&&localFile.name===file)$('fileHint').textContent='Selecionado: '+localFile.name;
}
function refreshMemoryDialog(){
  $('useMemory').checked=!!state.useMemory;$('autoMemory').checked=!!state.autoMemory;$('memoryTotal').textContent=state.memories.length+' de 150';
  const list=$('memoryList');list.replaceChildren();
  if(!state.memories.length){list.append(create('div','memory-empty','Nenhuma memória. Fale uma preferência ou ensine algo acima.'));return;}
  for(const m of state.memories){
    const item=create('div','memory-item'),content=create('div','memory-content'),buttons=create('div','memory-buttons');
    content.append(create('p',null,m.text),create('small',null,m.source||'Memória'));
    const edit=create('button','button secondary','Editar');edit.type='button';edit.onclick=()=>{
      const val=prompt('Corrija esta memória:',m.text);if(val===null)return;
      if(!val.trim()){ $('memoryFeedback').textContent='Digite uma informação válida.';return; }
      const idx=state.memories.indexOf(m);state.memories.splice(idx,1);
      const res=addMemory(state,val,'Editada');
      if(!res.ok){state.memories.splice(idx,0,m);$('memoryFeedback').textContent=res.reason;}else{$('memoryFeedback').textContent='Memória atualizada.';persist();refreshMemoryDialog();}
    };
    const del=create('button','button danger','Apagar');del.type='button';del.onclick=()=>{state.memories=state.memories.filter(x=>x.id!==m.id);persist();renderMemoryBadge();refreshMemoryDialog();$('memoryFeedback').textContent='Memória apagada.'};
    buttons.append(edit,del);item.append(content,buttons);list.append(item);
  }
}
async function unload(){
  if(generating||loading)return;
  if(engine){try{await engine.unload?.();}catch(e){console.warn('Falha ao liberar modelo',e);}}
  engine=null;modelKey=null;modelId='';engineError='';setEngineUI();
}
async function activate(){
  if(loading||generating)return false;
  if(engine&&modelKey===state.model)return true;
  if(engine)await unload();
  engineError='';loading=true;progress=0;
  $('progressBar').value=0;$('progressPercent').textContent='0%';$('progressText').textContent='Verificando compatibilidade…';notice('');setEngineUI();
  try{
    const result=await createLocalEngine(state.model,p=>{
      const v=Number.isFinite(p.progress)?Math.max(0,Math.min(1,p.progress)):0;
      progress=Math.max(progress,v);const percent=Math.floor(progress*100);$('progressBar').value=percent;$('progressPercent').textContent=percent+'%';
      const raw=String(p.text||'Carregando pesos do modelo…');
      $('progressText').textContent=raw.length>250?raw.slice(0,250)+'…':raw;
    },{localFile:localFile?.name===LLAMA_FILES[state.model]?localFile:null});
    engine=result.engine;modelKey=state.model;modelId=result.id;engineError='';notice(result.cacheless?'IA ativada nesta sessão, sem cache persistente.':modelId.includes('CPU')?'IA ativada no processador. As respostas podem demorar mais.':'IA ativada. Você já pode conversar.');
    return true;
  }catch(e){
    console.error('Falha ao ativar IA local',e);
    const raw=String(e?.message||e);
    engineError=raw.includes('WebGPU')||raw.includes('GPU compatível')||raw.includes('compatível com a GPU')||raw.includes('Armazenamento ou memória do navegador')||raw.includes('Selecione o arquivo')?raw:'Não foi possível baixar ou iniciar o modelo. Confira a conexão e a memória disponível. '+(state.model==='llama'?' Tente o modo Q3 do mesmo Llama em Configurações, ou escolha um modelo alternativo.':state.model==='llamaCompact'?' Tente importar o arquivo GGUF em Configurações ou escolha um modelo alternativo.':' Você pode escolher o modelo CPU em Configurações.');
    engine=null;modelKey=null;notice(engineError,'error',0);return false;
  }finally{loading=false;setEngineUI();}
}
async function generate(c){
  if(!engine||generating||loading||!c.messages.length||c.messages.at(-1).role!=='user')return;
  generating=true;stopped=false;failedChat=null;streaming={chatId:c.id,content:''};
  const {messages,memoryCount}=buildMessages(state,c);render();
  try{
    const answer=await streamAnswer(engine,messages,updatePartial,()=>stopped);
    const actual=answer||streaming.content.trim();
    if(actual)c.messages.push({role:'assistant',content:actual,interrupted:stopped,model:modelId,createdAt:Date.now()});
    if(!actual){failedChat=c.id;if(stopped)notice('Geração interrompida.');else notice('O modelo não gerou uma resposta. Tente novamente.','error',0);}
    else if(stopped)notice('Resposta interrompida.');
    else if(memoryCount)notice('Resposta personalizada usando '+memoryCount+(memoryCount===1?' memória.':' memórias.'));
    c.updatedAt=Date.now();persist();
  }catch(e){
    console.error('Falha durante geração',e);
    if(streaming.content.trim())c.messages.push({role:'assistant',content:streaming.content.trim(),interrupted:true,model:modelId,createdAt:Date.now()});
    else failedChat=c.id;
    notice(stopped?'Resposta interrompida.':'Não foi possível concluir a resposta. Confira o modelo e tente novamente.','error',0);
    persist();
  }finally{generating=false;stopped=false;streaming=null;render();}
}
async function submitMessage(){
  if(generating||loading)return;
  const text=$('message').value.trim();if(!text){$('message').focus();return;}
  if(!engine){notice('Ative a IA antes de enviar. Sua mensagem continuará no campo de texto.');await activate();if(!engine)return;}
  const c=active();
  // Uma mensagem pendente permanece como parte da conversa; agrupa dois turnos consecutivos para o formato do modelo.
  const previous=c.messages.at(-1);
  if(previous?.role==='user')previous.content=(previous.content+'\n\n'+text).slice(-3300);
  else c.messages.push({role:'user',content:text,createdAt:Date.now()});
  if(c.title==='Nova conversa')c.title=text.replace(/\s+/g,' ').slice(0,60);
  c.updatedAt=Date.now();
  if(state.autoMemory){const candidate=memoryCandidate(text);if(candidate){const res=addMemory(state,candidate,'Aprendizado automático');if(res.ok)notice('Nova memória aprendida. Você pode revisá-la no menu Memória.');}}
  $('message').value='';$('message').style.height='';persist();render();await generate(c);
}
$('newChat').onclick=createConversation;$('menu').onclick=openMenu;$('closeMenu').onclick=closeMenu;$('scrim').onclick=closeMenu;
$('theme').onclick=()=>{state.theme=state.theme==='dark'?'light':'dark';persist();setTheme();};
$('openSettings').onclick=settings;$('modelStatus').onclick=()=>{if(!engine&&!loading&&!generating)activate();else settings();};
$('activateButton').onclick=()=>activate();
$('composer').onsubmit=e=>{e.preventDefault();submitMessage();};
$('message').onkeydown=e=>{if(e.key==='Enter'&&!e.shiftKey&&!e.isComposing){e.preventDefault();submitMessage();}};
$('message').oninput=()=>{const el=$('message');el.style.height='auto';el.style.height=Math.min(el.scrollHeight,150)+'px';};
for(const b of document.querySelectorAll('.suggestion'))b.onclick=()=>{$('message').value=b.dataset.prompt;$('message').focus();};
$('stop').onclick=()=>{if(!generating)return;stopped=true;try{engine?.interruptGenerate?.()}catch(e){console.warn(e)}setEngineUI();};
$('retry').onclick=()=>generate(active());
$('modelSelect').onchange=showModelOptions;
$('modelFile').onchange=()=>{const file=$('modelFile').files?.[0];if(file?.name!==LLAMA_FILES[$('modelSelect').value]){$('fileHint').textContent='Selecione o arquivo com o nome indicado.';$('modelFile').value='';return;}localFile=file;showModelOptions();};
$('unloadModel').onclick=async()=>{await unload();notice('Modelo desativado nesta sessão.');};
$('settingsForm').onsubmit=async e=>{
  e.preventDefault();const changed=state.model!==$('modelSelect').value;state.name=$('assistantName').value.trim()||APP_NAME;state.mission=$('mission').value.trim();state.model=$('modelSelect').value;
  persist();$('settingsDialog').close();if(changed){await unload();notice('Modelo alterado. Ative-o novamente.');}render();
};
for(const button of document.querySelectorAll('[data-close]'))button.onclick=()=>$(button.dataset.close).close();
for(const id of ['settingsDialog','memoryDialog'])$(id).addEventListener('click',e=>{if(e.target===$(id))$(id).close();});
$('openMemory').onclick=()=>{refreshMemoryDialog();$('memoryFeedback').textContent='';$('memoryDialog').showModal();closeMenu();};
$('useMemory').onchange=()=>{state.useMemory=$('useMemory').checked;persist();renderMemoryBadge();};
$('autoMemory').onchange=()=>{state.autoMemory=$('autoMemory').checked;persist();};
$('addMemoryForm').onsubmit=e=>{e.preventDefault();const res=addMemory(state,$('memoryText').value,'Ensinada manualmente');$('memoryFeedback').textContent=res.ok?'Memória salva.':res.reason;if(res.ok){$('memoryText').value='';persist();renderMemoryBadge();refreshMemoryDialog();}};
$('clearMemories').onclick=()=>{if(state.memories.length&&confirm('Apagar todas as memórias? Seu histórico de conversas continuará salvo.')){state.memories=[];persist();renderMemoryBadge();refreshMemoryDialog();$('memoryFeedback').textContent='Memória limpa.';}};
$('exportData').onclick=()=>{const blob=new Blob([JSON.stringify(state,null,2)],{type:'application/json'});const url=URL.createObjectURL(blob);const a=create('a');a.href=url;a.download='lobi-project-ai-dados.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);$('memoryFeedback').textContent='Backup exportado. Guarde-o em local seguro.';};
render();
// Save the one-time model migration without removing chat history.
persist();


// Tools stay separate from inference to avoid keeping multiple large models in memory.
mountTools({
  async beforeRun(mode){if(loading||generating)throw Error('Aguarde a conversa atual terminar antes de utilizar esta ferramenta.');if(mode==='vision'||mode==='local-image')await unload();},
  useChat(context){const field=$('message');field.value=('Analise as informações abaixo e ajude-me a entender os resultados.\n\n'+context).slice(0,1800);field.focus();notice('Resultado incluído no campo de mensagem. Edite ou envie para conversar com o Llama.');}
});
