import { writeProjectExtension } from "./electron-app";

/** AC20 routing fixture: actual native tools and synthetic evidence, never R/C content proof. */
export async function writeResearchEntryProvider(
  workspace: string,
  selectedSourceIds?: string[],
): Promise<void> {
  const observationSheet = [
    "# 小组讨论同伴回应观察表",
    "每次记录同一小组中相邻的两次发言。前两行是构造样例，空栏供现场记录。听不清或无法判断时，写下原因并保留原话。",
    [
      "|前一句发言|本次回应|是否提出依据|判定|",
      "|---|---|---|---|",
      "|她退到门边，我觉得她在犹豫。|我也觉得。|无|附和|",
      "|她退到门边，我觉得她在犹豫。|你说她在犹豫，我觉得她在等人，因为她一直看着路口。|一直看着路口|有依据的另一种解释|",
      "|（现场记录）| | | |",
      "| | | | |",
    ].join("\n"),
  ].join("\n\n");
  const comparisonDesign = [
    "# 同一小组在两次讨论中怎样回应同伴",
    "本轮先交观察方案和记录工具。正式比较尚缺同一小组两个时点的课堂计数。",
    "教师在两次讨论中选择相同时长的观察窗口，记下话题、小组人数和实际观察分钟数，逐次照录相邻话轮。仅附和、提出有依据的回应、无法判断各记一栏。",
    "|小组与时点|观察分钟|可编码话轮|附和|有依据的回应|无法判断|\n|---|---|---|---|---|---|\n|第一次| | | | | |\n|第二次| | | | | |",
    "补齐两次记录后，用有依据的回应次数除以各自可编码的话轮数。若人数、话题或记录条件改变，在比较旁说明差异。仅凭两个观察窗口不足以把变化归因于讨论安排。",
  ].join("\n\n");
  await writeProjectExtension(
    workspace,
    "research-entry-fixture.ts",
    `
import { createAssistantMessageEventStream } from "@earendil-works/pi-ai";
const observationSheet = ${JSON.stringify(observationSheet)};
const comparisonDesign = ${JSON.stringify(comparisonDesign)};
const selectedSourceIds = ${JSON.stringify(selectedSourceIds ?? null)};
const usage={input:1,output:1,cacheRead:0,cacheWrite:0,totalTokens:2,cost:{input:0,output:0,cacheRead:0,cacheWrite:0,total:0}};
export default function(pi) {
  pi.registerProvider("research-entry-fixture", {baseUrl:"http://127.0.0.1:9/unused",apiKey:"LOCAL_FIXTURE",api:"research-entry-fixture",models:[{id:"gpt-6.1-sol",name:"AC20 local fixture",reasoning:true,input:["text"],contextWindow:1048576,maxTokens:4096,cost:{input:0,output:0,cacheRead:0,cacheWrite:0}}],
    streamSimple(model,context,options) {
      const messages=context.messages;
      if(messages.length>300)throw new Error("AC20 fixture exceeded one-stage tool budget");
      const failure=messages.find(message=>message.role==="toolResult"&&message.isError);
      if(failure)throw new Error("AC20 fixture tool failure: "+JSON.stringify(failure.content));
      const instructions=messages.filter(message=>message.role==="user").map(message=>JSON.stringify(message.content)).join("\\n");
      const match=instructions.match(/你是教育研究课题组的(研究者 A|研究者 B|资料员|导师)/);
      if(!match)throw new Error("AC20 fixture missing member instruction");
      const role={"研究者 A":"lead","研究者 B":"reviewer","资料员":"librarian","导师":"mentor"}[match[1]];
      const results=messages.flatMap((message,index)=>{
        if(message.role!=="toolResult"||message.isError)return [];
        try{const parsed=JSON.parse(message.content.filter(c=>c.type==="text").map(c=>c.text).join(""));return [{data:parsed.nextStage?parsed.result:parsed,index,callId:message.toolCallId}];}catch{return [];}
      });
      const statusResult=results.filter(result=>Array.isArray(result.data.artifacts)&&result.data.currentStage).at(-1);
      const status=statusResult?.data, phase=status?.currentStage;
      const lastUser=messages.findLastIndex(message=>message.role==="user");
      const known=[...(status?.artifacts??[]),...results.filter(result=>result.data.kind).map(result=>result.data)];
      const get=(kind,author)=>known.findLast(artifact=>artifact.stage===phase&&artifact.kind===kind&&(!author||artifact.role===author));
      const read=id=>results.some(result=>result.callId.endsWith("_read")&&result.data.id===id);
      const sources=(status?.evidence?.sources??[]).filter(source=>!selectedSourceIds||selectedSourceIds.includes(source.id));
      const readSources=sources.filter(source=>results.some(result=>result.data.access&&result.data.id===source.id)).map(source=>source.id);
      const knowledge=results.some(result=>Array.isArray(result.data.records)&&result.data.stage===phase);
      const draft=get("stage-draft","lead"), risk=get("stage-risk","reviewer"), critique=get("stage-critique","reviewer"), revision=get("stage-revision","lead"), verification=get("stage-verification","reviewer");
      const reviewOnly=status?.path==="review";
      const comparison="构造文献甲把提到前一见解计作回应，给理由另行编码。构造文献乙把给理由列为纳入回应的条件。两篇文献的回应次数不能直接相比。两段文字只用于比较定义，没有材料显示哪种讨论课更有效。";
      const content=reviewOnly ? comparison : "这是 AC20 确定性 Electron 路由验收的合成文本，不是真实文献结论。当前仅执行阶段 "+phase+"，沿用用户指定范围，不扩展完整流程。已通过 source-read 读取提供材料并保留定位。区分研究问题、构念与推断边界；满意度不能代替论证质量，关联不能写成因果。当前没有CSV，不声称完成数值复算；支持原文不足时保留待核验。所提供的方案或稿件不是早期阶段已经执行的证据。";
      const reviewQuestion={
        id:"comparison", question:"两篇文献如何界定回应？", unit:"各文的一条操作定义",
        material:"提供的两篇构造文献正文", method:"比较纳入一次回应的标准",
        path:"review", target:"finding", product:"两篇文献的比较", sourceIds:readSources, missing:""
      };
      const questions=status?.goal==="paper" ? [{id:"change",question:"同一小组的回应次数是否变化？",unit:"小组在两个等时观察期的回应次数",material:"两次等时计数",method:"描述变化",target:"finding",path:"quantitative",product:"计数对照表",sourceIds:[],missing:"两个时点的课堂计数"}] : [{id:"turns",question:"学生怎样回应同伴？",unit:"相邻两次发言",material:"课堂话轮",method:"按回应与附和编码",target:"design",path:"qualitative",product:"课堂观察表",sourceIds:[],missing:"真实课堂试用"},
        {id:"reasons",question:"学生怎样解释判断？",unit:"一条完整理由",material:"学生原答",method:"比较论据和替代解释",target:"design",path:"theoretical",product:"理由判断样例",sourceIds:[],missing:"学生原答"}];
      const toolHandoff={
        instructions:"先记录前一句，再照录学生回应并圈出理由。",
        boundaryExample:"“我也觉得”记为附和。学生用“她一直看着路口”解释“她在等人”，记为有依据的另一种解释。",
        trial:"构造样例已作AI试读，待教师课堂试用。"
      };
      const reviewNotes={
        "stage-risk":"若两文给出理由的门槛不同，同一段对话可以得到不同计数。",
        "stage-critique":"请交代两篇文献不同的记录单位及其对比较的影响。",
        "stage-revision":"已按两篇原文分别说明纳入条件，判断限于这两种定义。",
        "stage-verification":"已逐段核对甲乙的条件，修订后的判断在给定材料内成立。"
      };
      function bodyFor(kind) {
        if (reviewOnly) return content+(reviewNotes[kind]??"");
        if (role==="lead" && phase==="design" && ["stage-draft","stage-revision"].includes(kind)) {
          if (status.goal==="tool") return observationSheet;
          if (status.goal==="paper") return comparisonDesign;
        }
        const notes={
          "stage-critique":"请明确编码条件和仍待取得的材料。",
          "stage-revision":"已收窄结论并明确尚缺的材料。",
          "stage-verification":"已核对修订与取证边界。"
        };
        return content+(notes[kind]??"");
      }
      const publish=(kind,refs=[],verdict)=>({
        operation:"publish", revision:status.revision, stage:phase, kind, refs,
        sourceIds:readSources, questions:reviewOnly?[reviewQuestion]:questions,
        ...(!reviewOnly?{toolHandoff}:{}),
        ...(selectedSourceIds && status.taskScope?{scopeFindings:status.taskScope.ranges.map((r,rangeIndex)=>({
          rangeIndex, conclusion:"partially-supported", reason:"构造的选定文段支持观察描述，但不足以判断材料之外的教学影响。"
        }))}:{}),
        content:bodyFor(kind), ...(verdict?{verdict}:{})
      });
      const readArg=id=>({operation:"read",artifactId:id});
      const previous=status?.previousStageReview;
      const sourceRecord=results.filter(r=>r.callId.endsWith("_path-record")&&r.data.questionId==="comparison").at(-1)?.data;
      const recordRef=sourceRecord??results.filter(r=>r.callId.endsWith("_path-context")).at(-1)?.data.records?.at(-1);
      const reviewedText=revision??draft;
      const analysisInput=recordRef ? {pathRecordId:recordRef.id,questionResults:[{questionId:"comparison",recordId:recordRef.id}]} : {};
      const recentCall=(operation,match)=>results.some(r=>r.index>lastUser&&r.callId.endsWith("_"+operation)&&match(r.data));
      const stagePublish=(kind,refs=[],verdict)=>({...publish(kind,refs,verdict),...(reviewOnly&&phase==="analysis"&&role==="lead"?analysisInput:{})});
      function nextLiteratureAnalysisTool() {
        if (!reviewOnly || phase!=="analysis") return;
        if (role==="lead" && !recordRef) {
          return {operation:"path-record", questionId:"comparison", record:{
            path:"review", scope:"所给的两篇构造观察文献",
            approach:"逐篇比较回应的操作定义", limitations:"仅比较现有两段文本",
            evidence:readSources.map(id=>({
              id, sourceId:id, locatorId:"text:"+id, start:0, end:39,
              interpretation:id==="ENTRY-A"?"甲将提及前一见解作为条件":"乙同时要求给出理由"
            })),
            review:{
              inclusionCriteria:"只纳入提供的两篇定义了回应的文献",
              qualityAssessment:"两篇都列出判定条件，均无成效指标",
              selectionLimitations:"给定材料不足以代表所有课堂研究"
            }
          }};
        }
        if (role!=="reviewer" || !risk || !reviewedText) return;
        if (!recordRef) return {operation:"path-context"};
        if (!recentCall("read", r=>r.id===reviewedText.id)) return readArg(reviewedText.id);
        if (!recentCall("path-read", r=>r.id===recordRef.id))
          return {operation:"path-read", recordId:recordRef.id};
        if (!recentCall("path-review", r=>r.artifactId===reviewedText.id))
          return {
            operation:"path-review", recordId:recordRef.id, artifactId:reviewedText.id,
            verdict:"limited", reason:"两处原文对给出理由的要求确实不同。这个比较只适用于所给文献，不能据此判断哪种安排更好。"
          };
      }
      const literatureTool=nextLiteratureAnalysisTool();
      let args;
      if(!statusResult||statusResult.index<lastUser)args={operation:"status"};
      else if(status.status!=="running" || (status.goal==="paper" && !reviewOnly && phase==="analysis") || (reviewOnly && ["writing","audit"].includes(phase)))args=undefined;
      else if(!knowledge)args={operation:"knowledge",query:"研究问题 证据 边界"};
      else if(readSources.length<sources.length)args={operation:"source-read",sourceId:sources.find(source=>!readSources.includes(source.id)).id};
      else if(previous&&!read(previous))args=readArg(previous);
      else if(literatureTool)args=literatureTool;
      else if(role==="librarian"&&!get("stage-material","librarian"))args=publish("stage-material");
      else if(role==="reviewer"&&!risk)args=publish("stage-risk",previous?[previous]:[]);
      else if(role==="lead"&&!draft)args=stagePublish("stage-draft",previous?[previous]:[]);
      else if(role==="lead"&&critique&&!revision)args=read(critique.id)?stagePublish("stage-revision",[critique.id]):readArg(critique.id);
      else if(role==="reviewer"&&draft&&!critique)args=read(draft.id)?publish("stage-critique",[draft.id]):readArg(draft.id);
      else if(role==="reviewer"&&revision&&!verification)args=read(revision.id)?publish("stage-verification",[revision.id],"accept"):readArg(revision.id);
      else if(role==="mentor"&&verification&&revision&&!get("stage-review","mentor"))args=!read(verification.id)?readArg(verification.id):!read(revision.id)?readArg(revision.id):publish("stage-review",[revision.id,verification.id],"accept");
      const stream=createAssistantMessageEventStream();
      const callId="entry_"+role+"_"+messages.length+"_"+(args?.operation??"text");
      const output=args?[{type:"toolCall",id:callId,name:"research_group",arguments:args}]:[{type:"text",text:"本轮指定范围已交付或等待实际成果交接；不自动扩展其他阶段。"}];
      const message={role:"assistant",content:output,api:model.api,provider:model.provider,model:model.id,usage,stopReason:args?"toolUse":"stop",timestamp:Date.now()};
      // The literature exercise ends at its accepted analysis. Keep the next native
      // request pending until the test pauses the group through the project page.
      if(reviewOnly && phase==="writing") {
        const stop=()=>stream.push({type:"error",reason:"aborted",error:{...message,content:[],stopReason:"aborted",errorMessage:"Paused by user"}});
        if(options?.signal?.aborted) stop();
        else options?.signal?.addEventListener("abort",stop,{once:true});
        return stream;
      }
      queueMicrotask(()=>{
        if(options?.signal?.aborted){stream.push({type:"error",reason:"aborted",error:{...message,content:[],stopReason:"aborted",errorMessage:"Paused by user"}});return;}
        stream.push({type:"start",partial:{...message,content:[]}});
        if(args){stream.push({type:"toolcall_start",contentIndex:0,partial:message});stream.push({type:"toolcall_delta",contentIndex:0,delta:JSON.stringify(args),partial:message});stream.push({type:"toolcall_end",contentIndex:0,toolCall:output[0],partial:message});}
        else stream.push({type:"text_delta",contentIndex:0,delta:output[0].text,partial:message});
        stream.push({type:"done",reason:message.stopReason,message});
      });
      return stream;
    }
  });
}
`,
  );
}
