import assert from 'node:assert/strict';
import test from 'node:test';
import { runLayoutCheck, systemBrowser } from './helpers/browser-layouts.mjs';

test('地区包三种布局与日夜界面都把街角储备显示在首都圈内，区分开关与实际启用', systemBrowser, async t => {
  const result = await runLayoutCheck(t, ['desktop', 'portrait', 'mobile'],
    "import {createRegionPackPanel} from '/src/region-pack-panel.js';", async function () {
      const metro = { id:'metro', name:'首都圈', manifestUrl:'metro.json' };
      const extra = { id:'metro-reserve', name:'首都圈街角储备', manifestUrl:'reserve.json', optionalFor:'metro', ownDownloadBytes:1234500 };
      let notify;
      const state = { loaded:true, ready:false, sourceUrl:'/regional/catalog.json', catalog:{packages:[extra,metro]}, packages:{},
        updates:{items:[], downloads:{metro:1, 'metro-reserve':12345678}} };
      const manager = {getState:()=>state, subscribe(fn){notify=()=>fn(state);return ()=>{};}};
      const store = {theme:'day', read(){return {extensionUi:{theme:this.theme}};}};
      const panel = createRegionPackPanel({manager,store,document,boards:[{id:'japan',name:'日本',period:'现代'}]});
      const q = selector => document.querySelector(selector);
      const need = (value,message)=>{if(!value)throw Error(message);};
      for (const theme of ['day','night']) {
        state.packages = {};
        store.theme=theme;
        await panel.open({required:true});
        const base=q('[data-pack-id="metro"]'), child=q('[data-pack-id="metro-reserve"]');
        need(q('.lj-pack-dialog').dataset.theme === theme, '日夜主题');
        need(base.contains(child) && child.querySelector('h4'), '选装资料应作为首都圈子项');
        need(q('.lj-pack-intro').textContent.includes('任一地区') && document.activeElement===base, '新用户默认首都圈并可选择任一地区');
        need(child.textContent.includes('地图') && child.textContent.includes('抽提') && child.textContent.includes('1.2 MB'), '用途与子件大小');
        state.packages.metro={enabled:true,active:false,usable:false,installed:{schemaVersion:1,version:'old'}};
        notify();
        need(q('[data-pack-action="install:metro"]').textContent==='更新地区资料', '完整旧安装首次升级须显示更新');
        state.operation={packId:'metro-reserve',phase:'error',failedPackId:'common',failedChunkId:'a'.repeat(64),error:'下载失败（503）'};
        notify();
        need(child.querySelector('.lj-pack-phase').textContent.includes('公共资料包') && !child.textContent.includes('a'.repeat(64)), '失败显示实际依赖名称');
        state.operation=null;
        state.packages.metro={enabled:false,active:false,usable:true,installed:{version:'2'}};
        state.packages['metro-reserve']={enabled:true,active:false,usable:true,optionalFor:'metro',installed:{version:'2',bytes:1234500}};
        notify();
        need(child.querySelector('.lj-pack-badge').textContent.includes('首都圈'), '父级停用时子件提示');
        const installedMetro=state.packages.metro;
        delete state.packages.metro;
        state.packages['metro-reserve'].usable=false;
        notify();
        need(child.querySelector('.lj-pack-badge').textContent==='等待安装首都圈' && q('[data-pack-action="install:metro-reserve"]').hidden, '已移除父件不能从已装子件误触重装');
        state.packages.metro=installedMetro;
        state.packages['metro-reserve'].usable=true;
        notify();
        need(!q('[data-pack-action="remove:metro"]').hidden && !q('[data-pack-action="enable:metro"]').hidden, '基础地区可启停和移除');
        state.packages.metro.active=state.packages.metro.enabled=state.packages['metro-reserve'].active=state.ready=true;
        notify();
        need(child.querySelector('.lj-pack-badge').textContent==='已启用', '子件随父地区恢复');
        const rect=child.getBoundingClientRect(), parent=base.getBoundingClientRect();
        need(rect.width>0 && rect.left>=parent.left && rect.right<=parent.right+1 && child.scrollWidth<=child.clientWidth+1, '子项横向越界');
        state.ready=false;
      }
      panel.destroy();
    });
  assert.deepEqual(result,['ok','ok','ok']);
});

test('地区资料的暂选开关合批生效，直接关闭同样确认修改，编辑阻挡时保留选择', systemBrowser, async t => {
  const result = await runLayoutCheck(t, ['desktop', 'portrait', 'mobile'],
    "import {createRegionPackPanel} from '/src/region-pack-panel.js';", async function () {
      const ids = ['metro','kinki'];
      const catalog = {packages:ids.map(id=>({id, name:id, manifestUrl:id+'.json'}))};
      const state = {loaded:true, ready:true, sourceUrl:'/regional/catalog.json', catalog,
        packages:{metro:{installed:{version:'2'}, enabled:true, usable:true, active:true},
          kinki:{installed:{version:'2'}, enabled:false, usable:true, active:false}}};
      let mounts = 0, allowed = true, report, submitted = 0;
      const manager = {getState:()=>state, subscribe(fn){report=()=>fn(state);return ()=>{};},
        setEnabledBatch(changes, apply) {
          submitted++;
          return apply(() => {
            for (const [id, value] of Object.entries(changes)) {
              state.packages[id].enabled = state.packages[id].active = value;
            }
            report(); return true;
          });
        }};
      const panel = createRegionPackPanel({manager, document, onChangePackages:async commit => {
        if (!allowed) return false;
        mounts++;
        await commit(); return true;
      }});
      const q = action => document.querySelector('[data-pack-action="'+action+'"]');
      const box = document.getElementById('living-japan-region-pack-panel');
      const need = (value, message) => { if (!value) throw Error(message); };
      const wait = async predicate => {
        for (let i=0;i<60;i++) {
          if (predicate()) return;
          await new Promise(resolve=>setTimeout(resolve,10));
        }
        throw Error('地区开关未完成');
      };
      try {
        await panel.open();
        q('enable:metro').click();
        q('enable:kinki').click();
        need(!q('apply-enabled')?.hidden && mounts===0 && submitted===0,'连续暂选不应立即重建');
        q('apply-enabled').click();
        await wait(()=>q('apply-enabled').hidden);
        need(mounts===1 && submitted===1 && !state.packages.metro.enabled && state.packages.kinki.enabled,'混合开关只重建一次');
        q('enable:metro').click();
        q('enable:kinki').click();
        allowed = false;
        q('close').click();
        await wait(()=>submitted===2 && box.open && !q('apply-enabled').disabled);
        need(!box.hidden && mounts===1 && !q('apply-enabled').hidden,'现有离开保护拒绝时保留暂选');
        allowed = true;
        box.dispatchEvent(new Event('cancel', {cancelable:true}));
        await wait(()=>box.hidden);
        need(mounts===2 && submitted===3 && state.packages.metro.enabled && !state.packages.kinki.enabled,'直接关闭合批一次应用');
      } finally { panel.destroy(); }
    });
  assert.deepEqual(result,['ok','ok','ok']);
});
