import assert from 'node:assert/strict';
import test from 'node:test';
import {runLayoutCheck, systemBrowser} from './helpers/browser-layouts.mjs';

test('已存角色与上一步各自返回；三端恢复勾选、改名和手动表单，无需再次发送', systemBrowser, async t => {
  const results = await runLayoutCheck(t, ['desktop','portrait','mobile'],
    "import {createCastAnchorPlannerModal} from '/src/cast-anchor-modal.js'; import {anchorDraftId} from '/src/cast-anchor-draft.js';",
    async () => {
      const ctx = {characterId:0, chatId:document.body.dataset.layout, characters:[{name:'演示用学生'}]};
      const key = 'livingJapan.anchorDraft.v1.' + anchorDraftId(ctx);
      const name = '早川夏';
      const place = label => ({path:label, placeName:label});
      // An existing v1 draft has no navigation bookmark.
      localStorage.setItem(key, JSON.stringify({subView:'overview', activeStep:3, step2Phase:'slots',
        suggestedCharacters:[{name,aliasesText:'夏',homeAreaKeys:[],schoolAreaKeys:[],workAreaKeys:[],leisureAreaKeys:[]}],
        batchCandidates:[{name,aliases:['夏'],homeCandidates:[place('甲地'),place('乙地')],schoolCandidates:[],workCandidates:[],
          hangoutCandidates:[place('书店'),place('公园')],selectedHomeIdx:0,selectedHangoutIndices:[0]}]}));
      let sends = 0;
      const makeModal = () => createCastAnchorPlannerModal({document, window, getContext:()=>ctx});
      let modal = makeModal();
      const open = () => modal.open({customSender:()=>{sends++; throw Error('继续操作重新发送');}});
      const sel = selector => document.querySelector('#living-japan-anchor-dialog ' + selector);
      const click = action => sel('[data-anchor-action="'+action+'"]').click();
      const footer = () => sel('.lj-cmodal-foot .is-back').click();
      const edit = (selector, value) => {
        const field = sel(selector); field.value = value; field.dispatchEvent(new Event('input',{bubbles:true}));
      };
      const check = (ok, message) => { if (!ok) throw Error(message); };
      await open();
      check(!sel('header [data-anchor-action="show-saved-characters"]'), '空总览重复返回');
      click('enter-wizard');
      sel('[data-slot="home"][data-cand-idx="1"]').click();
      sel('[data-slot="hangout"][data-cand-idx="1"]').click();
      edit('[data-step3-slot-edit="0:home:1:note"]','我的备注');
      edit('[data-step3-alias="0"]','夏同学');
      click('show-saved-characters');
      check(sel('[data-anchor-action="enter-wizard"]').textContent.includes('③'), '总览缺续编第三步');
      modal.destroy(); modal = makeModal(); await open(); click('enter-wizard');
      const picked = () => check(sel('[data-slot="home"][data-cand-idx="1"]').getAttribute('aria-pressed') === 'true'
        && sel('[data-slot="hangout"][data-cand-idx="0"]').getAttribute('aria-pressed') === 'true'
        && sel('[data-slot="hangout"][data-cand-idx="1"]').getAttribute('aria-pressed') === 'true'
        && sel('[data-step3-slot-edit="0:home:1:note"]').value === '我的备注','第三步现有编辑丢失');
      picked(); footer();
      check(sel('[data-step2-alias="0"]').value === '夏同学','第三步修改的简称在上一步丢失');
      edit('[data-step2-alias="0"]','夏夏'); footer();
      check(modal.getState().step2Phase === 'scope', '片区确认的上一步应只回到圈地区');
      sel('.lj-cmodal-foot [data-anchor-action="go-step2-slots"]').click();
      sel('.lj-cmodal-foot [data-anchor-action="goto-step"][data-step="3"]').click();
      picked(); check(sel('[data-step3-alias="0"]').value === '夏夏','第二步简称未同步回原候选');
      click('show-saved-characters'); click('open-manual-create');
      edit('[data-manual-field="name"]','手写角色'); click('show-saved-characters'); click('enter-wizard');
      check(sel('[data-manual-field="name"]').value === '手写角色', '手动编辑中途中断丢失');
      check(!sel('.lj-cmodal-foot .is-back') && sends === 0, '手动页重复返回或再次发送');
      for (const kind of ['home','school','work','hangout-0']) {
        const button = () => sel('[data-anchor-action="clear-manual-slot"][data-slot="'+kind+'"]');
        check(button().dataset.clearReady === 'false','空槽出现暖色提醒');
        edit('[data-manual-slot-field="'+kind+':note"]','只写备注');
        check(button().dataset.clearReady === 'true' && !button().disabled, '文字没有即时点亮清空');
        button().click();
        check(!button() || (button().disabled && button().dataset.clearReady === 'false'),'清空后仍有内容');
      }
      modal.destroy(); localStorage.removeItem(key);
    });
  assert.deepEqual(results,['ok','ok','ok']);
});
