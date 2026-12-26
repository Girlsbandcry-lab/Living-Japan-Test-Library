// LJ-R79-WALKTHROUGH: the invitation, settings and in-tour sections share this catalogue.
const look = (id,title,text,target,extra={}) => ({id,title,text,target,action:'read',...extra});
const press = (id,title,text,target,result,extra={}) => ({id,title,text,target,result,action:'click',practice:true,...extra});
const fill = (id,title,text,target,value,extra={}) => ({id,title,text,target,value,action:'field',practice:true,...extra});
const section = (label,...steps) => ({label,steps});
function chapter(role,id,label,sections,options={}) {
  const steps = sections.flatMap((part,i)=>part.steps.map(step=>({...step,section:i})));
  return {role,id,label,title:label,sections:sections.map((part,index)=>({
    label:part.label, start:steps.findIndex(s=>s.section===index),
  })),steps,demoChat:'4月7日 15:30 小雨。示例市，木窗咖啡店。',...options};
}
const user = (...args)=>chapter('user',...args);
const author = (...args)=>chapter('author',...args);
const diag='[data-go="diagnostic"]', preview='[data-lj-diag-record="preview"][aria-pressed="true"]';
const calendar='[data-story-peek-toggle]', date='[data-cal-day="9"]', trialReport='[data-story-peek-action="diagnostic"]';
const prompt='[data-lj-diag-tab="prompt"]', fullText='.lj-diagnostic-reading pre,.check11-reading pre';
const mapQuery='[data-map-query]', placeRow=id=>'[data-lj-map="search-choose"][data-map-entity="'+id+'"]';
const start='[data-lj-map="origin"][data-map-entity="U0001"]', end='[data-lj-map="destination"][data-map-entity="U0003"]';
const walking='[data-lj-map="travel"][data-map-travel="walking"]', depart='[data-lj-map="depart"]';
const star='[data-lj-map="toggle-favorite"]';
// HD-GROUP-TOUR · 原章节的同一步在单栏要打开目录或返回列表。
const cityTerms='[data-weather-area][data-place-name="示例市"]';
const cityScope='[data-env-area="00012"]',groupScope='[data-env-area="group:area-group:practice-light"]';
const citySearch='.lj-area-terms .lj-material-search input';
const envRow=id=>'[data-material-read="material::'+id+'"]';
const oldFog=cityScope+'[data-material-detail="material::tn.weather.fog"]';
const nightFog=cityScope+'[data-material-detail="material::TN_T700000"]';
const keptFog='[data-env-keep="builtin:tn.weather.fog:03"]';
const climateLine=id=>'.lj-cal-output[open] pre [data-env-fragment="'+id+'"]';
const lightFolder='[data-tree-open="material::tn.light"]';
const evening=envRow('tn.light.slot-21-24'),lengths=envRow('tn.light.daylength');
const night=envRow('TN_T700000');
const searched='.lj-area-terms:has([data-material-action="clear"]:not([hidden])) ';
const findCafe=()=>fill('search','先找木窗咖啡店','在地图搜索框输入「木窗」。找到同名地点时，先看店名下方的地区。',mapQuery,'木窗',{result:placeRow('U0001')});
const followTrial=()=>press('report','把试算带到诊断','点「去诊断详查」，刚才选的日期和地点会一起带过去。聊天草稿保持原样。',trialReport,'[data-lj-diag-record="calendar"][aria-pressed="true"]');
const showPrompt=(marker,text)=>press('full','核对提示词全文',text,prompt,fullText,{contains:marker});
const userChapters=[
  user('background','背景从哪里来',[
    section('从草稿看效果',
      look('draft','先看这句草稿','地点、日期、天气都写进了示例聊天。这里可以试操作，退出后不会把它发到酒馆。','#send_textarea'),
      press('preview','发消息前先预览','点「诊断」，看当前草稿和聊天能带出哪些资料。这里只用一间咖啡店做例子。',diag,preview),
      showPrompt('木窗咖啡店','在「提示词全文」中找木窗咖啡店。这里列出给正文 AI 的背景，人物怎么行动仍由故事决定。')),
    section('查看读取来源',
      press('source','地点和时刻从哪儿读到','点「读取通道」查看来源。有优先标签会标明标签名，另从本轮输入读到的内容会分开列。','[data-lj-diag-tab="channels"]','[data-lj-diag-tab="channels"][aria-pressed="true"]'),
      look('actual','上轮记录留给已经发出的那一轮','修改草稿后看「当前预览」。想核对上轮实际展开，才去看「上轮记录」。这次练习没有发送消息。','[data-lj-diag-record="actual"]')),
  ]),
  user('travel','找地点和出发',[
    section('查店名，设起终点',
      findCafe(),
      press('start','把店设为起点','点搜索结果里的「起」。接着可以换个名字继续搜，起点会保留。',start,'[data-lj-map="origin"][data-map-entity="U0001"]',{check:'origin'}),
      fill('park','再找林荫庭院','把搜索词换成「林荫」。',mapQuery,'林荫',{result:placeRow('U0003')}),
      press('end','把庭院设为终点','在林荫庭院这一行点「终」，起点和终点就齐了。',end,'[data-lj-map="exit-search"]',{check:'destination'})),
    section('把路线写进草稿',
      press('route','收起搜索，看路线','退出搜索，起点和终点都会留在路线栏。','[data-lj-map="exit-search"]',walking,{check:'closedSearch'}),
      press('walk','这段路用步行','点「步行」看预计用时。交通资料不全的地方，可以换一种走法。',walking,depart+':not(:disabled)'),
      press('depart','出发后先看草稿','点「出发」。示例框会多一段行程，目的地是林荫庭院。你还可以继续写人物要做的事。',depart,'#send_textarea',{contains:'林荫庭院',done:'行程已写进示例草稿，没有发送。'})),
  ],{demoChat:'4月7日 15:30 小雨。'}),
  user('favorites','收藏和读正文',[
    section('回到地图焦点',
      findCafe(),
      press('choose','点店名定位','点「木窗咖啡店」这一行，地图会定位到店。结果列表还可以继续用。',placeRow('U0001'),'[data-map-search-row="U0001"].is-active-search-row'),
      press('exit','收起搜索结果','退出搜索，看看店名、一句话介绍和同一层的附近地点。','[data-lj-map="exit-search"]',star+'[data-focus-mark="content"]')),
    section('收藏，打开资料',
      press('star','把常去的店收好','点店名旁的收藏标记。这里已有正文，收藏后会同时保留星和书签。',star,star+'[data-focus-mark="both"]'),
      press('read','展开这家店的资料','点「正文」。店铺自己写的内容、专属切片和通用词条分开放，方便按需查阅。','[data-lj-map="read"]','.lj-reader-overlay [data-reader="close"]')),
  ]),
  user('dates','日历和活动',[
    section('分清预告和正日',
      press('open','先看故事当天','点「日历」。故事是 4 月 7 日，庭院灯会要到 9 日才举行，今天看到的是预告。',calendar,'[data-story-peek-popover] .lj-calendar',{contains:'庭院灯会'}),
      press('day','试一试灯会正日','点 9 日，活动从预告变成正日。附近的其他活动可作选题参考，是否带出要看当前地点。',date,date+'[aria-pressed="true"]')),
    section('核对试算',
      followTrial(),
      showPrompt('庭院灯会','在「提示词全文」找庭院灯会。回到「当前预览」仍按原聊天读取。')),
  ],{calendarEvent:true}),
  user('missing','查为什么没带出',[
    section('先看本轮结果',
      press('preview','先核对落点和时间','点「诊断」。本轮在木窗咖啡店，15:30。想查的「夜场散席」没有出现。',diag,'[data-lj-diag-action="probe"]'),
      look('filters','「全部」合并前三项','会带出、被关闭、没写正文，都先看本轮条件。时间没到的切片，要按名字单独查。','[data-lj-diag-filter="all"]')),
    section('点名一张没出现的切片',
      press('why','打开定向查询','点「查未激活原因」，可以直接找一个目标。','[data-lj-diag-action="probe"]','[data-lj-probe-query]'),
      fill('keyword','输入「夜场散席」','看到同名结果时，看它是哪个地点的专属切片。','[data-lj-probe-query]','夜场散席',{result:'.lj-diag-probe-item',contains:'夜场散席'}),
      press('read','看还缺什么条件','点这一张切片。它要求周六、22:00 至次日 06:00，还要读到场内词。只写店名不会带出。','.lj-diag-probe-item','.lj-diag-probe-scroll',{contains:'夜场散席'})),
  ]),
];

const form='[data-material-editor] ', base=form+'[data-jump="base"]', body=form+'[name="body"]', detail='[data-material-detail]';
const edit='[data-detail-action="edit"]', save=form+'[data-me-save]', menu='[data-material-action="add"]';
const editPlace='[data-action="browse-edit"]', savePlace='[data-place-edit="save"]';
const wood='[data-material-read="material::demo.wood"]', light='.lj-realm-light', calendarMode='[name="calendarMode"]';
const layer=id=>'[data-material-enter="layer:'+id+'"]';
const channel=(id,label,what)=>press('type','到「'+label+'」',what,layer(id),menu,{check:'layer'});
// LJ-TOUR-CREATE · 位置和类型都由当前新建菜单选择。
const chooseLeaf='[data-create-kind="leaf"]';
const newTerm=(name,detail)=>[
  press('new','在当前目录新建','点「＋新建」，先看新词条放在哪一层。',menu,chooseLeaf),
  press('leaf','选「独立词条」',detail,chooseLeaf,form+'[name="name"]'),
  fill('name','取名「'+name+'」','填名字，保留当前位置。上级留空会建在这一类的顶层。',form+'[name="name"]',name),
];
const writeBase=(name,example)=>[
  press('body','打开「'+name+'」','切到正文页，前面填的设置还在。',base,body),
  fill('write','写一句容易认出来的内容','照填「'+example+'」，稍后在试算或详情里核对。',body,example),
  press('save','保存并返回','保存后看详情里显示的正文和条件。',save,detail,{contains:example}),
];
const openWood=()=>press('wood','打开「木窗与长桌」','这条通用资料已手动挂在木窗咖啡店。',wood,edit);
const openTrial=()=>press('try','拿这条资料试算','点「试算」。看日历采用的地点和日期，再看目标有没有带出。','[data-detail-action="try"]','.lj-cal-trial-info');
const chooseArea=()=>[
  press('direct','限定在示例市','点「指定地区」就能挑地区。要给多条资料共用同一范围，可改选地区组合。','[data-region-mode="direct"]','[data-region-choice="00012"]'),
  press('city','选「示例市」','选中示例市，下面的庭院、会馆和店铺都在范围内。','[data-region-choice="00012"]','[data-region-remove="00012"]'),
];
const authorChapters=[
  author('place','新建一个地点',[
    section('定好上级',
      press('new','在会馆里再开一家店','已选中木窗咖啡店。点地区栏的「新增」，先看新店会建在哪一层。','[data-action="browse-add"]','[data-create-at="0"]'),
      press('parent','和咖啡店并排','选「同级」，直接上级是庭院会馆。要在木窗咖啡店里建包间，就选「下级」。','[data-create-at="0"]','#lj-place-name'),
      fill('name','店名填「雨声书屋」','只填表面名就可以保存。手头没有坐标时，先把归属放对。','#lj-place-name','雨声书屋')),
    section('写独立正文',
      press('text','打开「正文与切片」','列表里看一句话介绍。定位到本店后要用的独有细节，写进常驻正文。','[data-place-edit="tab"][data-tab="text"]','#lj-place-body'),
      fill('write','给这家店留个记号','在常驻正文填「门口挂一枚铜铃。」。同类资料与独立正文分开管理。','#lj-place-body','门口挂一枚铜铃。'),
      press('save','保存后核对路径','点「保存并返回」。确认书屋的上级是庭院会馆，正文里能看到铜铃。',savePlace,'[data-browse-detail]',{contains:'门口挂一枚铜铃。'})),
  ],{begin:'cafe'}),
  author('classification','分类和同类补充',[
    section('写一份共用资料',
      channel('IN','场馆与店铺','这次给一类店写通用资料。街区和户外场所用旁边一类。'),
      ...newTerm('庭院茶座','这里新增的分类也能供地点选择。要细分已有业态，可先进入相应目录。'),
      ...writeBase('通用正文','座位围着庭院。')),
    section('让一家店使用分类',
      press('edit','给石阶咖啡角选分类','示例已回到「地区」的石阶咖啡角。这家店没有独立正文。点「编辑资料」。',editPlace,'[data-place-edit="open-type-sheet"]',{before:'peer'}),
      press('show','点开点位分类','只改所属分类，原来的店名和上级都保留。','[data-place-edit="open-type-sheet"]','[data-type-query]'),
      fill('search','搜索「庭院茶座」','刚建的分类也在这里。','[data-type-query]','庭院茶座',{result:'[data-type-option]',contains:'庭院茶座'}),
      press('pick','选中庭院茶座','看点位分类是否换成了庭院茶座。','[data-type-option]','[data-place-edit="open-type-sheet"]',{contains:'庭院茶座'}),
      press('apply','保存后看「通用词条」','点「保存并返回」。符合条件时这里会按同类补充。已有独立正文的店要再用同类资料，可以手挂。',savePlace,'[data-browse-detail]',{contains:'庭院茶座'})),
  ],{begin:'package'}),
  author('slices','场内词和切片',[
    section('先看适用地点',
      channel('IN','场馆与店铺','本章给已经挂在咖啡店里的通用资料补一张切片。'),
      openWood(),
      press('new','给这条资料加一段','点「新增条件切片」。先核对整条条件，整条不满足，本片也不会带出。','[data-detail-action="add-slice"]',form+'[data-slice-row] [data-condition-add="sliceKeywords"]')),
    section('再看场内词',
      press('scene','加一项「场内词」','点「＋场内词」。这次只在店里提到特定词时补充这段，其他限制先不加。',form+'[data-slice-row] [data-condition-add="sliceKeywords"]',form+'[name="sliceKeywords"]'),
      fill('word','场内触发词填「等雨」','保留「同类自动」。只有在适用的地点读到「等雨」，这段才会出现。若改成「仅手动挂接」，还要把本片挂到具体地点。',form+'[name="sliceKeywords"]','等雨'),
      fill('piece','切片正文填「伞架在门边。」','通用正文继续保留。这里只写满足场内词时多出的细节。',form+'[name="sliceBody"]','伞架在门边。'),
      press('save','保存后看场内词','「本片手挂 0 处」只数直接挂这张片的地点。按同类补充或手挂整条时，仍会判断普通切片。',save,detail,{contains:'等雨'}),
      press('check','回到当前预览','这次示例草稿写了「木窗咖啡店，等雨」。点「诊断」查看结果。',diag,preview),
      showPrompt('伞架在门边','找「伞架在门边」。本处手挂的整条资料满足条件，这一片也跟着出来了。')),
  ],{begin:'package',demoChat:'4月7日 15:30 小雨。示例市，木窗咖啡店，等雨。'}),
  author('environment','按地区带出环境',[
    section('选范围',
      look('entry','先决定是写环境还是店内细节','天气和环境按当地条件判断。要写一类店的共性，去「场馆与店铺」。',layer('TN')),
      ...newTerm('石阶回声','这篇环境要写正文。目录夹只管这一组资料的范围和开关。'),
      ...chooseArea()),
    section('定带出方式',
      press('auto','让范围内的地点自动使用','选「按地区自动带出」。如果只想在点名或手动挂接时出现，才选另一项。','[data-wake-mode="auto_regional"]','[data-wake-mode="auto_regional"][aria-pressed="true"]'),
      ...writeBase('环境正文','石阶传来回声。'),
      openTrial()),
    section('给示例市换雾，保留一片',
      press('city-open','从示例市查看词条','点「查看词条」，看看示例市沿用了哪些稿。',cityTerms,cityScope+' [data-env="append"]',{before:'city'}),
      fill('city-search','搜「雾」','在词条搜索框输入「雾」。',citySearch,'雾',{result:searched+envRow('tn.weather.fog')}),
      press('city-read','点开「雾」','点词条名，看当前沿用的雾有哪些切片。',envRow('tn.weather.fog'),oldFog+' [data-env="replace"]'),
      press('city-replace','点「改用」','要替换原来的雾。如果只想多用一条，点「借用词条」。',oldFog+' [data-env="replace"]',cityScope+'[data-env-choosing] [data-env="create"]'),
      fill('city-find','搜「巷中夜雾」','输入「巷中夜雾」。现在可以搜其他地区的稿。',citySearch,'巷中夜雾',{result:searched+night}),
      press('city-borrow','选「巷中夜雾」','点稿名看原文。原稿会留在原来的地区。',night,nightFog+' [data-env="apply"]'),
      press('city-keep','勾选六月的雨雾','两片雨雾日期不同。只勾 06-01 至 07-20 这一片。','label:has('+keptFog+')',keptFog+':checked'),
      press('city-save','点「确认改用」','改用后看稿名下的保留数量。下辖沿用这条的地方也会跟着换。',nightFog+' [data-env="apply"]',nightFog+' .lj-env-source',{contains:'保留 1 片'})),
    section('查原文并恢复沿用',
      press('city-try','在示例市试算','点「试算」。6 月 18 日晚 9 点小雨伴浓雾，看看新稿和保留片。',nightFog+' .lj-mat-head [data-detail-action="try"]',climateLine('demo.climate.mist'),{check:'climateTrial'}),
      press('city-locate','点雨雾原文','点这句话，回到「雾」里核对日期。',climateLine('builtin:tn.weather.fog:03'),oldFog+' [data-slice-card="builtin:tn.weather.fog:03"]'),
      press('city-back','回到「巷中夜雾」','点「返回巷中夜雾」。刚才只查看了原片。',oldFog+' .lj-mat-crumbs > button.lj-nav-back-accent',nightFog+' [data-env="restore"]'),
      press('city-restore','让示例市重新沿用','点「恢复沿用」，撤销这次改用。',nightFog+' [data-env="restore"]',oldFog+' .lj-env-source',{contains:'沿用'}),
      press('city-return','返回示例市','点「返回地区」，看刚才修改的地区。','[data-context-return="back"]',cityTerms)),
    section('地区组合 · 只改两处',
      press('group-open','给「两市夜景」调整环境','点「调整环境」。切换成员只换预览，改动仍对两市生效。','[data-rg="environment"]',groupScope+' [data-env="append"]',{before:'lightGroup'}),
      look('group-tree','找左边的词条目录','「天光与昼夜」收了十篇全国稿和九篇关东甲信专稿。',lightFolder,
        {single:press('group-tree','打开词条目录','点「目录」，找「天光与昼夜」。','.lj-area-terms .lj-tree-entry',lightFolder)}),
      press('group-light','进入「天光与昼夜」','点目录名。看这一组有多少条仍在沿用。',lightFolder,evening,{check:'groupLight'}),
      press('group-evening','点开「二十一点至午夜」','点「日本全国」的同名稿，看看要换掉的原文。',evening,groupScope+' [data-env="replace"]'),
      press('group-replace','改用另一条夜景','点「改用」，这次只替换一条。',groupScope+' [data-env="replace"]',night),
      press('group-mist','点开「巷中夜雾」','先看夜雾出现的时间和天气。',night,groupScope+' [data-env="apply"]'),
      press('group-apply','确认改用「巷中夜雾」','这次不保留原片，直接点「确认改用」。夜里没有浓雾时，原来的夜景也不会补回来。',groupScope+' [data-env="apply"]',groupScope+' [data-env="restore"]',{check:'groupOne',done:'两地的同题原稿已由夜雾替代，其余十七篇仍沿用。'}),
      look('group-list','找刚才调整的那一条','点开「已调整」可以只看改过的稿。这次留在全部列表里继续看。','[data-env="filter"][data-show="changed"]',
        {single:press('group-list','返回天光与昼夜','点返回，刚才换的稿还在这一组里。',groupScope+' [data-detail-action="back"]',lengths)}),
      press('group-day','点开「昼夜长短」','只想在这组里停用它。先点词条名看正文。',lengths,groupScope+' [data-env="hide"]'),
      press('group-hide','只在这组屏蔽「昼夜长短」','点「屏蔽」。以后想重新沿用，仍在这里点「恢复沿用」。',groupScope+' [data-env="hide"]',groupScope+' [data-env="restore"]',{check:'groupTwo',done:'沿用十六篇，改用一条，屏蔽一条。'}),
      press('group-try','核对示例市今晚的正文','点「试算」，看夜雾原句出现几次。',groupScope+' .lj-mat-head [data-detail-action="try"]',climateLine('demo.climate.mist'),{check:'groupTrial',done:'巷中夜雾只出现一次，原夜景和昼夜长短都没带出。'})),
  ],{begin:'package',climatePractice:'group',demoChat:'2026年6月18日 21:00，小雨伴浓雾。示例县示例市。'}),
  author('festival','节庆正日和预告',[
    section('选活动范围',
      channel('EV','节庆与活动','为示例市安排一场灯会。'),
      ...newTerm('庭院灯会','这次要给一场活动填会期和预告。整座城市都能收到预告时，可把范围定在市这一级。'),
      ...chooseArea()),
    section('填会期和预热',
      press('schedule','点「＋会期」','要让日历排出正日，先加会期。',form+'[data-condition-add="schedule"]',form+'[name="schedule"]'),
      fill('date','会期填「4月9日」','保留「适用范围内到期自动带出」。只在具体场馆提醒时，再补举办地点和到场要求。',form+'[name="schedule"]','4月9日'),
      press('lead-time','展开「节前预热」','这次希望灯会开始前就能看到预告。只在正日提醒时选「不预热」。',form+'[data-lead-field="leadDays"] summary',form+'[data-lead-field="leadDays"][open] [data-lead-days="3"]'),
      press('lead','选「3 天」','4 月 9 日举办，提前 3 天就从 4 月 6 日开始预告。',form+'[data-lead-field="leadDays"][open] [data-lead-days="3"]',form+'[data-lead-field="leadDays"][open] [data-lead-days="3"][aria-pressed="true"]'),
      ...writeBase('活动正文','入口挂纸灯。')),
    section('对照预告和正日',
      press('open','查看 4 月 7 日的预告','故事当天还没到会期，先在小日历找庭院灯会。',calendar,'[data-story-peek-popover] .lj-calendar',{contains:'庭院灯会'}),
      press('day','点 9 日看正日','活动从预告变成正日。试算不会把聊天改到这一天。',date,date+'[aria-pressed="true"]')),
  ],{begin:'package'}),

  author('realm','当地历法和日照',[
    section('有月日的世界',
      press('entry','先看谁用这套历法','从天气与环境打开「地区与历法」。本章只改演示板块。仅一处使用时，先选地区组合。','[data-material-action="realm-calendar"]',calendarMode),
      fill('months','历法选「自定义月份」','先试有月日的世界。每个新月需要月名和天数，按书里的顺序排列。',calendarMode,'custom',{result:'[name="monthName"]',option:'自定义月份'}),
      fill('month','给第一个月取名','试填自己的月名，如「潮月」。每月天数可以不同。这里先保留 30 天。','[name="monthName"]','潮月',{free:'month'}),
      press('season','展开「季节与别名」','多个不相邻的月份也能属于同一季。','[data-month-row] summary','[data-month-row] details[open] [name="monthSeason"]'),
      fill('rain','给这个月选个季节','例如「雨季」。词条选一次季名，就能用在该季所有月份。下一节换另一种写法，这张月表不保存。','[name="monthSeason"]','雨季',{free:'season'})),
    section('只记季节的世界',
      fill('named','改选「只记季节，无年月日」','没有固定月表，就让故事自己说现在是什么季节。这里不按公历月份猜。',calendarMode,'seasonal',{result:'[name="seasonNames"]',option:'只记季节，无年月日'}),
      fill('list','写下故事里的季名','试填「恒纪元、乱纪元」或自定季名，用顿号隔开。只有故事写出季名，才会采用这一季的条件。','[name="seasonNames"]','恒纪元、乱纪元',{free:'seasons'})),
    section('只改一季的天色',
      press('special','展开「昼夜与日照」','给其中一季加一个例外，当地其他季节的日照不变。',light+' summary',light+'[open] [data-add-light="seasons"]'),
      press('add','按季节加例外','有月表时也可以单独选月份。同一个月两边都选了，按月份的设置处理。','[data-add-light="seasons"]','[data-exceptions] select'),
      fill('sunless','例外日照选「永夜」','永夜改变天色判断，钟表仍照常走。固定日出日落还可以跨过午夜。','[data-exceptions] select','sunless',{option:'永夜'}),
      press('epoch','勾一个要采用永夜的季节','选刚才填的一个季名。示范选最后一季，写到这一季时，哪怕是正午也按夜间判断。','[data-light-choices]','[data-light-choices] label:has(:checked)',{check:'season'}),
      press('save','保存这套无月日历法','点「保存历法」。只写入本章示例。下次建环境词条时，可以在当地选这些季名。','[data-realm-save]','[data-material-action="realm-calendar"]',{check:'savedCalendar',done:'已存入示例。关掉导览后，自己的历法保持原样。'})),
  ],{begin:'package',calendarPractice:true}),
  author('verify','改稿和核对结果',[
    section('修改一篇通用正文',
      channel('IN','场馆与店铺','先找一篇在木窗咖啡店实际使用的资料。'),
      openWood(),
      press('edit','打开词条编辑','改这份资料，取用它的地点都会读到改稿。若是本店独有，应该回地区写地点正文。',edit,base),
      ...writeBase('通用正文','桌边夹着蓝色书签。')),
    section('从试算查到提示词',
      openTrial(),followTrial(),
      showPrompt('蓝色书签','在提示词里找「蓝色书签」。这次看到的是日历试算，上轮记录仍保留当时的结果。')),
  ],{begin:'package'}),
];
const shortcuts=chapter('both','tips','顺手的小操作',[
  section('只追加地点',
    findCafe(),
    press('append','这次只写目的地','点店名旁的「＋」。只追加地点不需要先设起点，后面可以接着写人物要做的事。','[data-lj-map="append"][data-map-entity="U0001"]','#send_textarea',{contains:'木窗咖啡店'})),
  section('核对落点',
    press('preview','在诊断里复核店名','若同名地点很多，保留完整路径更容易认准。',diag,'[data-lj-diag-place="U0001"]')),
],{demoChat:'4月7日 15:30 小雨。'});
export const WORKFLOW_CHAPTERS=Object.freeze([...userChapters,...authorChapters]);
export const WORKFLOW_CHAPTER_OPTIONS=Object.freeze([...WORKFLOW_CHAPTERS,shortcuts]);
export const WORKFLOW_ROLE_CHAPTERS=Object.freeze(Object.fromEntries(['user','author'].map(role=>[
  role,Object.freeze(WORKFLOW_CHAPTERS.filter(row=>row.role===role).map(row=>row.id)),
])));
export function workflowChapters(scope = 'all', role) {
  const rows=scope==='all'?WORKFLOW_CHAPTERS:WORKFLOW_CHAPTER_OPTIONS.filter(row=>row.id===scope);
  return rows.filter(row=>!role||row.role===role||row.role==='both');
}

export function workflowSteps(scope = 'all', role) {
  return workflowChapters(scope, role).flatMap(chapter => chapter.steps.map((entry, index) => ({
    ...entry, id: `${chapter.id}:${entry.id}`, stepId: entry.id,
    chapterId: chapter.id, chapterLabel: chapter.label, chapterSummary: chapter.summary,
    chapterIndex: index, chapterCount: chapter.steps.length,
  })));
}

export function workflowStep(chapterId, index = 0, role) {
  if (!Number.isInteger(index) || index < 0) return null;
  return workflowSteps(chapterId, role)[index] || null;
}
