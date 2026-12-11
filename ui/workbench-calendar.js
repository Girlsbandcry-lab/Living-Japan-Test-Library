import {applyWorkbenchCalendar,workbenchBoardRule,workbenchCalendarData} from '../src/workbench-calendar.js';
import {openRealmCalendarDialog} from './realm-calendar-editor.js';

export function openWorkbenchCalendar(ui,draft,{onSave,referenceData,regionId}={}) {
  const data=changes=>workbenchCalendarData(changes.size ? applyWorkbenchCalendar(draft,changes,referenceData) : draft,referenceData);
  return openRealmCalendarDialog({
    doc:ui.doc || ui.hostDoc || document,project:true,data,
    raw:()=>({boardRealmOverride:workbenchBoardRule(draft),regions:data(new Map()).materialLibrary.regions}),
    commit:changes=>onSave(applyWorkbenchCalendar(draft,changes,referenceData)),
  },regionId);
}
