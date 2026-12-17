// LJ-PILOT-VENUE · 长名单共用所在栏的位置，选中规则由各个原入口决定。
export function presentChoiceSheet(dialog){
  const form=dialog.closest('.lj-material-editor');
  const fit=()=>{
    const area=form.getBoundingClientRect();
    Object.assign(dialog.style,{left:area.left+'px',top:area.top+area.height*.1+'px',width:area.width+'px',height:area.height*.9+'px'});
  };
  if(form){
    fit();
    const watch=new ResizeObserver(fit);
    watch.observe(form);
    dialog.addEventListener('close',()=>watch.disconnect(),{once:true});
  }
  dialog.showModal();
}
