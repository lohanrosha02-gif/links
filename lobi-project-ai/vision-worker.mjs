const MODEL='HuggingFaceTB/SmolVLM-256M-Instruct';
const CDN='https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.8.1';
let lib,processor,model,working=false;
const send=(type,x)=>self.postMessage({type,...x});
async function init(){
  if(model&&processor)return;
  lib=await import(CDN);
  lib.env.allowLocalModels=false;
  lib.env.useBrowserCache=true;
  if(lib.env.backends?.onnx?.wasm)lib.env.backends.onnx.wasm.numThreads=1;
  const progress_callback=p=>{
    if(p.status==='progress')send('progress',{text:'Baixando SmolVLM · '+Math.round(p.progress||0)+'% de '+(p.file||'arquivo')});
    else if(p.status==='initiate')send('progress',{text:'Preparando os pesos de visão…'});
  };
  const config={dtype:{embed_tokens:'q8',vision_encoder:'q8',decoder_model_merged:'q8'},progress_callback};
  processor=await lib.AutoProcessor.from_pretrained(MODEL,{progress_callback});
  let gpu=false;try{gpu=!!(await self.navigator?.gpu?.requestAdapter?.());}catch{}
  try{model=await lib.AutoModelForVision2Seq.from_pretrained(MODEL,{...config,device:gpu?'webgpu':'wasm'});}
  catch(e){
    lib.env.useBrowserCache=false;
    send('progress',{text:'Tentando modelo de visão pelo processador, sem cache…'});
    model=await lib.AutoModelForVision2Seq.from_pretrained(MODEL,{...config,device:'wasm'});
  }
}
self.onmessage=async({data})=>{
  if(working)return;working=true;
  try{
    await init();
    const image=await lib.RawImage.fromBlob(data.file);
    const question='Answer in Brazilian Portuguese if possible. Be accurate and do not invent text. '+String(data.question).slice(0,800);
    const prompt=processor.apply_chat_template([{role:'user',content:[{type:'image'},{type:'text',text:question}]}],{add_generation_prompt:true});
    const inputs=await processor(prompt,[image],{do_image_splitting:false});
    let result='';
    const streamer=new lib.TextStreamer(processor.tokenizer,{skip_prompt:true,skip_special_tokens:true,callback_function:s=>{result+=s;send('partial',{text:result});}});
    send('progress',{text:'Analisando a imagem…'});
    const output=await model.generate({...inputs,max_new_tokens:220,do_sample:false,streamer});
    if(!result.trim()){
      const row=output.tolist()[0].slice(inputs.input_ids.dims.at(-1)).map(Number);
      result=processor.tokenizer.decode(row,{skip_special_tokens:true});
    }
    if(!result.trim())throw Error('O modelo não retornou uma análise. Tente outra pergunta.');
    send('done',{text:result.trim()});
  }catch(e){send('error',{message:String(e?.message||'Falha na análise local.').slice(0,250)});}
  finally{working=false;}
};
