// HD-LEAD-PROTOCOL · 交法随本轮权限和可见编号变化，规则与示例放在一起。
const list=rows=>rows.filter(Boolean).join('\n');
const sections=rows=>rows.filter(Boolean).join('\n\n');
const area=(name,body)=>'## '+name+'\n'+body;
const encode=x=>JSON.stringify(x);
const answer=text=>'<content>\n'+text+'\n</content>';

function lookupGuide(s,withTerms){
  if(!s.allowLookup)return '';
  const places=s.hasPlaces,tree=withTerms&&s.hasTerms;
  const scope=[places&&(s.amends?'本工程已建地点':'地点'),tree&&'分类和词条',s.hasSources&&'已选资料的书名、条目名和原文'].filter(Boolean);
  const [first,second]=s.examplePlaces||[];
  const peer=s.examplePeer||second||first||s.exampleArticle||s.exampleFolder;
  const down=s.exampleDown||s.exampleFolder||s.hasChildren&&first;
  const read=s.exampleArticle||s.editPlace||s.exampleSource||peer;
  function example(action,title,guide,value){
    if(!guide||!value)return '';
    return '### '+action+' · '+title+'\n'+guide+'\n查阅资料模式输出示例（'+action+'）：\n'+
      '<查询>'+encode({[action]:[value]})+'</查询>';
  }
  const actions=[
    example('下查','查看下级',list([
      places&&s.hasChildren&&'地点只列直属下级，没列完时对同一地点再下查。',
      tree&&'分类和目录夹展开各级条目，主词条列出下属切片。'
    ]),down),
    example('上查','核对上级路径',list([
      places&&!s.amends&&'地点沿归属查到顶层。',
      tree&&'分类、目录夹和词条查所属目录。'
    ]),peer),
    example('平查','查看同级',list([
      places&&!s.amends&&'地点查同一上级下的其他地点和同级片区，没列完可再平查。并列不表示步行可达。',
      tree&&'分类和词条查同级条目。'
    ]),peer),
    example('搜','按关键词找资料','用关键词查'+scope.join('、')+'。'+(s.hasSources?'查到书中条目时，按 R 号回到「参考资料」核对原文。':''),String(s.keyword||'关键词').split(/\r?\n/)[0]),
    example('读','展开正文',list([
      places&&'P 号读地点正文和专属切片。'+(s.editSlice?'读 E 号时也会带出所属地点。':''),
      tree&&'C 号读本类通用正文，T 号读词条正文，读主条时一并展开切片。',
      s.hasSources&&'参考资料已附全文。要核对条目位置，用本轮 R 号或能唯一定位的“书名 / 条目名”。'
    ]),read)
  ];
  return area('查阅资料',sections([
    '只有缺失的资料会改变判断时才查。只交一行查询，等结果回来再答复或拟单。\n各例独立。可以把几种查法合在同一行，总计最多 10 个目标。每种查法都用字符串数组。“搜”填关键词，其余可填本轮编号或名称。重名时补归属路径。查到新编号后才能使用。',
    ...actions
  ]));
}

function conversation(s,withTerms){
  const sample=withTerms?
    ['两间同类的阅览室能共用一篇正文吗？','可以。要是两间布局差不多，先共用一篇通用正文就够了。\n\n要是其中一间把书架设在夹层，找本书得先爬一段窄楼梯，我会给这间单写常驻。到时通用稿就不会跟着出现了。借还台的位置如果也影响人物走动，就在这篇里一起写清楚。']:
    ['礼堂雨天才搬出来的伞架，平时也要写吗？','平时的介绍可以只留门厅原来的样子。\n\n雨天再出现的伞架和地上的水痕，可以放进礼堂的专属切片。'];
  return area('直接答复',list([
    '作者问可行性或讨论取舍时，先答最关心的一点，再回应其余问题。复杂委托只追问会改变结论的缺口。能先确定的部分照常说明。',
    '**分清作者已定的事实、资料的记载、对作品的印象和自己的建议**。凭印象提出的想法要标明哪里还需核实。关键背景欠缺时，可请作者补充相关设定。',
    s.review&&'核对同一对象的同一栏，把现稿、待审回稿和未改的部分分清。商量是否退回时先讨论影响，不能当成已经退回或要求再拟单。',
    '统计要说清范围，直属只算下一层。举例不冒充完整名单。用实际名称，重名补上级。让作者不翻目录也能看懂。对作者说出处用书名和条目名，只有明确问编号时，才在名称旁另列本封编号。',
    '全部段落放在一对 <content> 和 </content> 里，段落之间空一行。\n',
    '### 作者问“'+sample[0]+'”','直接答复模式输出示例：',answer(sample[1])
  ]));
}

const onlyType={动作:'新建分类',暂代号:'N1',上级:'场馆与店铺',名称:'新分类名称',仅建分类:true};
const edit=place=>({动作:'改写',对象:place,档次:'主舞台',栏目:['一句话介绍'],要点:'只调整介绍，常驻正文和归属保持不变'});
function orderExample(title,intro,rows){
  return '### 拟工作单模式完整输出示例（'+title+'）：\n'+answer(intro)+
    '\n\n<操作>\n{\n  "工作要求": "各项共同遵守的写法",\n  "本轮工作": [\n    '+
    rows.map(encode).join(',\n    ')+'\n  ]\n}\n</操作>';
}
function example(title,guide,...rows){
  return '#### '+title+'\n'+guide+'\n'+(rows.length>1?'两项连写示例：':'单项填写示例：')+'\n'+rows.map(encode).join(',\n');
}
function assignment(s,full){
  const {editPlace,editSlice,editTerm,editCategory,parent,sampleRefs=[]}=s;
  const local=full&&parent;
  const article=sampleRefs.length?{参考:sampleRefs.slice(0,2)}:{};
  const place=editPlace||(local?'N2':'');
  const weather=s.weather?{天气:[s.weather]}:{};
  const siteHint=[editPlace&&'本工程地点 P 号',local&&'同单新地点 N 号'].filter(Boolean).join('或');
  const planning=full&&list([
    '### 先查分类，再决定是否新建',
    '先核对同一系统中本工程和板块包的已有分类。'+(s.allowLookup?'相关目录没列全时，先查相应分支。':'依据不足时先留作待核实。')+'对照同名、近义、用途、上级路径和下级分类，能沿用就沿用。',
    '- 新建子类时，“上级”填同一系统的父分类 C 号，可以选板块包自带分类或本工程分类。若父分类也是同单新建，就填它的 N 号。新建的子类属于本工程，不改父分类。',
    '- 确需新建顶层分类时，“上级”填“场馆与店铺”或“街区与户外”。D 号是环境或活动的目录夹，不能当地点分类。',
    '- 只保存分类、不交写手时填 "仅建分类":true。'
  ]);
  const levels=local&&list([
    '### 地点建在哪里，归入哪一类',
    '地点的“上级”填地区或地点 P 号，也可用同单新地点的 N 号。“分类”另填可归入的具体分类 C 号或同单新分类的 N 号。查过仍缺合适分类时，也可提出建议的分类名。',
    '按作者设想的用途和要求的详略选择档次。若档次会影响地点拆分，先和作者商量。',
    '- 路过只写一句话介绍。单独一行，不超过 60 字，句中不用分号，句末不用句号。',
    '- 常去写一句话介绍和常驻正文，写清出入口、动线和设施。',
    '- 主舞台也写这两栏。先交代全貌和通道，能独立成景的区域另列下级地点。'
  ]);
  const sample=local?orderExample('同单新建分类和地点','这单共两项。你确认后，先保存一个分类，再把归入该类的一处新地点交给写手。',[
    onlyType,{动作:'新建地点',暂代号:'N2',上级:parent,名称:'新地点名称',分类:'N1',档次:'常去',...article,依据:'作者已确定的用途、位置和使用者',要点:'写清入口朝向、室内布局与日常使用痕迹'}
  ]):full?orderExample('只保存一个分类','这单只保存一个分类，不需要写手交稿。',[onlyType]):
    orderExample('只改已有地点的介绍','这单请写手只改一句话介绍，常驻正文保持原样。回稿后由你决定是否采用。',[{...edit(editPlace),...article}]);
  const items=[];
  if(full)items.push(example('新建带通用正文的分类',
    '需要通用正文时，省略“仅建分类”，另填“要点”。分类只写一篇通用正文，不加切片。“地区”填单个地区名或地点号。'+(siteHint?'“归入地点”用数组，填写'+siteHint+'。':''),
    {动作:'新建分类',上级:'街区与户外',名称:'通用分类名称',要点:'只写同类地点共用的格局与日常用途'}));
  if(local)items.push(example('新建下级地点','上级只点出方位和入口，下级写自身结构，楼层与朝向要能对上。',
    {动作:'新建地点',上级:'N2',名称:'下级地点名称',档次:'路过',要点:'用一句话交代所在位置与用途'}));
  if(place)items.push(example('给地点加专属切片',
    '上级用'+siteHint+'。至少填场内词或适用条件。若两者都有，需命中任一词并满足所有条件。先写清部位，再写当时的变化。\n“词”'+(s.weather?'和“天气”':'')+'用数组。“时刻”填起止时间。还可按适用历法填“季节”“月份”“上中下旬”“日期”“每月日期”“星期”“时段”。月份和每月日期用整数数组。'+(s.date?'日期如 "5-1" 或 "5-1 至 5-3"。':''),
    {动作:'加切片',上级:local?'N2':editPlace,名称:'地点专属切片名称',时刻:'17:30-20:00',...weather,词:['具体部位名'],要点:'写明该部位在傍晚的变化'}));
  if(full){
    items.push(example('新建环境词条','环境和活动的上级用'+(s.japan?'气候区名、':'')+(s.hasPlaces?'地区 P 号或':'')+'“不限地区”。'+
      (s.japan?'在「现代日本」板块包中，填具体地点号时按其所在的气候区划定范围，不能据此精确到某个区县或限定室内外。':'')+
      '时刻用起止时间，天气和词用数组。',
      {动作:'新建环境',上级:'不限地区',名称:'环境词条名称',...weather,时刻:'13:00-17:00',要点:'写适用地区普遍能感到的变化，不限定一家店'}));
    const activity={动作:'新建活动',暂代号:'N3',上级:'不限地区',名称:'活动名称',...(local?{场馆:'N2'}:editPlace?{场馆:editPlace}:{词:['活动名称']}),
      ...(s.date&&{会期:'11月2日-11月3日',预热:2}),要点:'写活动的现场布置和参与方式'};
    const guide='场馆、词、会期至少有一项。'+(siteHint?'场馆用'+siteHint+'。':'')+'本工程新建的活动按场馆或激活词取用时，要识别到指定场馆或命中激活词。只设会期时，进入会期便自动带出。设了场馆仍要按日期自动带出时填 "到期自动":true。单日不写跨日对比，全天不限定钟点。';
    const preheat='预热填 0 至 15 天，有会期才能设预热。仅预热的切片要挂在已设正数预热的活动主稿下。准备稿多天共用，不写固定倒计时。';
    items.push(s.date?example('新建活动及其预热切片',guide+'\n'+preheat+'下例的两项要一起列入同一张单。',activity,
      {动作:'加切片',上级:'N3',名称:'准备阶段名称',会期:'仅预热',要点:'只写两天共用的准备工作，不写正式开场'}):
      example('新建活动',guide+'\n'+preheat+'日期按本工程实际历法填写。',activity));
    items.push(example('给环境或活动加普通切片','上级用'+(s.hasCustomTerms?'本工程主词条 T 号或':'')+'同单主稿 N 号。用时刻或天气限定。地区和词沿用主稿，活动还沿用场馆和会期。不能在切片下再加切片。',
      {动作:'加切片',上级:'N3',名称:'活动时段名称',时刻:'14:00-16:00',要点:'只补充这一时段的现场变化'}));
  }
  if(editPlace)items.push(example('改写本工程地点',(full?'P 号沿用原分类，':'用 P 号指定地点，')+'只改作者指定的栏目。“栏目”可填“一句话介绍”“常驻正文”或两栏。未指定时优先补缺，两栏都空按档次补齐，两栏已有则路过改介绍、其余改常驻。档次只用于地点。',
    full?edit(editPlace):{动作:'改写',对象:editPlace,栏目:['常驻正文'],要点:'只修改常驻正文，保留介绍与归属'}));
  if(editSlice)items.push(example('改写本工程地点的专属切片','用 E 号指向原片，不换上级。未改的词和条件省略，沿用原值。',
    {动作:'改写',对象:editSlice,要点:'只改专属片的正文，保留原有场内词和条件'}));
  if(full&&editCategory)items.push(example('补写或改写本工程分类的通用正文','用 C 号定位通用正文。',
    {动作:'改写',对象:editCategory,要点:'保留共同用途，删去只属于某一处的方位'}));
  if(full&&editTerm)items.push(example('改写本工程的环境或活动','用 T 号定位主稿或具体切片。活动的会期、预热、场馆或激活词由主稿设置。',
    {动作:'改写',对象:editTerm,要点:'只调整正文，不改适用地区和条件'}));
  return area('拟工作单',sections([
    '只有作者明确交办才拟单。交回的是建议单，作者核准后才由制作台保存或派发。'+
    (editPlace||editTerm||editCategory?'新建和补空栏照常收存。改写已有内容时，作者确认采用前仍以现稿为准。':''),
    '### 先答复，再附一份操作\n在一对 <content> 和 </content> 里说明安排，分别说清几项需要写稿、'+(full?'几项只保存分类，':'')+'还有哪些事需要作者核定。\n对作者用实际名称说明，编号用于操作中的定位字段。答复后空一行，只交一份操作。“本轮工作”按作者点名的顺序列项。只填适用字段，键名和字符串用英文双引号。',
    '### 整单要求和单项内容\n“工作要求”写在单头，全单共用。作者已撤回的内容不转达。写手只看本单和随单资料，写作要求用实际名称，代号只填在定位字段里。',
    list(['各项分别填写以下内容。','- 依据写明本项所需的世界设定，区分作者已定的事实和参考资料的记载。',
      '- 要点写用途、范围、结构和允许写手发挥的部分。作者指定篇幅时才填“篇幅”。',
      sampleRefs.length&&'- 参考用数组，只列本项需要且标作「按单随附」的 R 号。公共场所不附个人资料。个人或团体专用场所只附相关且获准的资料，可通过物件和使用痕迹表现主人。']),
    full?'### 上级、对象和暂代号分别怎么填\n新建时用“上级”指明归属，改写时用“对象”指定原稿，两者不并用。已有对象填本轮编号，去掉方括号。\n同单新项被其他项引用时，给它一个唯一的 N 号作“暂代号”。声明一次，同一单里可以多次引用。':
      '### 上级和对象怎么填\n增补只能改写已有地点及其专属切片，或给已有地点加切片。加切片用“上级”，改写用“对象”。两者不并用。填本轮编号，去掉方括号。',
    planning,levels,sample,'---',
    '### “本轮工作”数组中的条目示例\n以下只示范各项怎么填。选取需要的条目放进同一份操作，不再交第二份操作。'+(full?'\n'+(local?'N2 是上面完整示例中的新地点。':'')+'N3 在下面的活动示例中声明。引用暂代号时，声明它的条目也要放在同一张单里。':''),
    ...items
  ]));
}
export function leadProtocol(withTerms,lookup={},assign=true){
  const canAssign=assign&&(withTerms||!!lookup.editPlace);
  return {format:sections([
    '# 交回格式\n按本轮来意选一种交法。用到编号，先对照本封目录或原条目的类别、名称、归属和实际可见的内容。以下示例只展示正式交付，不代表作者的委托。标签成对使用，不加代码框。标题、示例说明和分隔线都不用交回。',
    !lookup.allowLookup&&lookup.lookupRound&&'本轮查阅已结束。只用现有资料'+(canAssign?'答复或拟单。':'答复。')+'缺少的依据向作者说明。',
    lookupGuide(lookup,withTerms),conversation(lookup,withTerms),canAssign&&assignment(lookup,withTerms)
  ])};
}
