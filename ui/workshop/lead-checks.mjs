// HD-LEAD-PHASES · 六段原文由内置预设维护，只给本轮实际收到的资料和交法补定位。
import {builtinSources} from './builtin-source.mjs';
import {reviewMacros} from './native-slots.mjs';

const sections=['制作核对',...Object.values(reviewMacros)];
// HD-LEAD-EMPHASIS · 只标出组信中的重点，原模板仍用于识别作者保留的预设。
const emphasis={
  制作核对:'每段先看适用条件',
  核对沟通:'只有作者明确问编号，才把本封编号附在名称旁'
};
const systems=['地点','场馆与店铺','街区与户外','天气与环境','节庆与活动'];
const names=xs=>xs.map(name=>'<'+name+'>').join('、');
const join=xs=>xs.filter(Boolean).join('');
export function leadChecks(parts,setup,custom,options){
  const {lookup={},assign,withTerms,voice,lookupResult}=options;
  const query=lookup.allowLookup,finished=!query&&lookup.lookupRound>0;
  const has=(id)=>setup?.preset?.rows.some(r=>r.id===id&&r.enabled&&r.triggered!==false);
  const site=parts.地点||'',book=parts.四大词条系统||'',project=parts.工程||'';
  const receipts=lookup.review,queue=project.includes('<待做工作>');
  const history=parts.讨论||[],summary=history.some(r=>r.label==='此前讨论摘要');
  const chat=history.some(r=>r.role!=='system');
  const article=systems.map(name=>name+'已展开正文').filter(n=>(site+'\n'+book).includes('<'+n+'>'));
  const ref=!!parts.参考资料;
  const only=withTerms?'':'增补只涉及已有地点和专属切片。';
  const directories=systems.slice(1).map(n=>n+'目录').filter(n=>book.includes('<'+n+'>'));
  const target=[site.includes('<地点目录>')&&'地点',directories.length&&'词条'].filter(Boolean).join('和');
  const plans=[query&&'确定要查就只交一行查询，等下一封再答。',assign?'不查且明确交办才在答复后空一行附一份操作。':'','其他情况只交答复。'].filter(Boolean);
  const notes={
    核对任务:[
      receipts&&'若本题涉及待审回稿，分清商量、确认采用和另行委托。',
      join([summary&&'先看 <此前讨论摘要>。',parts.拍板&&'在 <正式拍板> 核对适用范围。',chat&&'接着看 <讨论与来信> 中作者的原话。']),
      join([has('hd-lead-duty')&&'按 <统筹职责与四方关系> 分清操作人。',queue&&'涉及进度才看 <待做工作>，已排项目不重复拟单。',receipts&&'待审稿确认前仍用现稿。',assign?only+'只有作者本次明确要求拟单或交办制作时，才选拟工作单。':'本轮只讨论，不拟单。'])],
    核对依据:[
      join([ref&&'故事里原有的设定，先核相应作品在 <参考资料> 里的记载。',site.includes('<地点目录>')&&'问已建内容或地图周边，依 <地点目录> 分清本工程与板块自带。选址和同名不能证明它就是故事里的那一处。',directories.length>0&&'共用写法才查相应分类，分类不能证明某处已有这种设施。']),
      join([ref&&'在 <参考资料> 以 R 号对照书名、条目名和原句，**核实说的是谁、哪一处**。',site.includes('<地点目录>')&&'在 <地点目录> 以 P 号核对地点名称、类型和上级路径，以 E 号核对切片所属地点。',directories.length>0&&'在'+names(directories)+'中对 C 的类别和父类、D 的目录归属、T 是主条还是哪一条的切片。D 夹本身没有正文。',assign&&withTerms&&'N 只对应本单拟建项。',lookupResult&&'看 <本轮查阅结果> 是否解答了这件事。无关就换来源，不跟着无关目录继续翻。',
        article.length?'要看工程原文时，按对象和栏目查'+names(article)+'。':target&&'本封的'+target+'未附展开正文，只按各自目录和介绍判断。',receipts&&'本题问改稿时才比同一栏的现稿和待审回稿，未改栏只看现稿。',lookup.fresh&&'新入现稿已经写入工程。']),
      query?'若缺口会改变判断，依 <交回格式> 中的「查阅资料」选动作。'+(target?'已找到对应的工程条目而缺正文，先读它。查归属才翻上下级。':'')+'没定位才搜。一行合计最多 10 个目标。决定查阅就直接转第 6 段。':(finished?'本轮查阅已结束。':'本轮不再查阅。')+'仅说明本封能证实哪些，哪部分尚未核实。'],
    核对写法:[
      has('hd-lead-reading-guide')&&'按 <阅读工程资料> 分清已知和推测。',
      article.includes('地点已展开正文')?'地点原稿查 <地点已展开正文>。':site.includes('<地点目录>')?'地点上下级以 <地点目录> 为准。':'',
      join([site.includes('# 地点说明')&&'问临时变化，按「地点说明」核实专属切片。',book.includes('<场馆与店铺>')&&book.includes('<街区与户外>')&&'问通用分类，查 <场馆与店铺> 或 <街区与户外>。',book.includes('<天气与环境>')&&book.includes('<节庆与活动>')&&'问天气或活动，按 <天气与环境> 或 <节庆与活动> 的登记条件判断。',assign&&'实际拟单才按 <交回格式> 中的「拟工作单」核对写稿档次。'])],
    核对沟通:[receipts&&'本题若要求审稿，只说指定栏目变化和具体影响。','',
      join([ref&&'需要说出处就说书名、条目名和这条实际写的事。',voice?'按 <说话人格> 和作者说话。':has('main')&&setup.preset.rows.some(r=>r.id==='main'&&r.content?.includes('<山雀人格>'))?'按 <山雀人格> 的口吻和作者说话。':''])],
    核对复查:[
      withTerms&&'总项数应等于写稿项数加仅建分类项数。',
      ref&&'按「参考资料说明」核实随单权限。公共场所不附个人资料，“仅统筹”不随单，保密事实不转述。',
      withTerms?'同单新项被引用时声明唯一暂代号。分类先查同名、近义、用途和归属，能沿用就沿用。确需细分可在同系统现有分类下新增，不改父类。分清分类的上级、地点的上级和地点所属的分类。':only],
    核对格式:[
      plans.join(''),
      assign&&'只有拟单才核对答复与操作的项数和顺序。',
      '\n\n默认起手用 </thinking> 收好核对，自选起手按实际开头配对。**在普通回复里从所选块的开始标签写到结束标签**。只交答复也要把正文放在成对的 content 标签里。']
  };
  const result={};
  for(const row of builtinSources.lead.source.prompts){
    const key=sections.find(k=>row.content?.startsWith('{{'+k+'}}\n'));
    if(!key)continue;
    const text=row.content.slice(key.length+5);
    const [heading,body]=text.split('\n\n');
    let raw=text;
    if(notes[key]){
      const lines=body.split('\n');
      if(key==='核对复查'&&!assign){
        lines[1]='  本轮只讨论，整段跳过。';
        lines[3]='  不向写手交办任务。';
        lines[5]='  不交操作块。';
      }else for(let i=0;i<3;i++)lines[2*i+1]+=notes[key][i]||'';
      raw=heading+'\n\n'+lines.join('\n');
    }
    if(emphasis[key])raw=raw.replace(emphasis[key],'**$&**');
    const extra=custom[key]||'';
    if(extra)raw+='\n\n'+extra;
    const quiet=[key==='制作核对'&&'本次连接已关闭思考。直接按本次交付格式作答。',extra].filter(Boolean).join('\n');
    result[key]={raw,block:raw,name:heading,leadSection:true,template:row.content,extra,quiet};
  }
  return result;
}
