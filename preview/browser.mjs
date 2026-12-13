import {existsSync,readdirSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';

// LJ-R81-HEADLESS: only the manual self-check can request a local Chromium binary.
const folder=resolve(process.env.PLAYWRIGHT_BROWSERS_PATH||fileURLToPath(new URL('../.review-browser/',import.meta.url)));

export function installedShell(){
  if(!existsSync(folder))return;
  const versions=readdirSync(folder,{withFileTypes:true})
    .filter(dir=>dir.isDirectory()&&dir.name.startsWith('chromium_headless_shell-'))
    .map(dir=>dir.name).sort((a,b)=>b.localeCompare(a,'en',{numeric:true}));
  for(const version of versions){
    const base=join(folder,version);
    const folders=[base,...readdirSync(base,{withFileTypes:true}).filter(d=>d.isDirectory()).map(d=>join(base,d.name))];
    for(const directory of folders){
      for(const name of ['chrome-headless-shell','headless_shell']){
        const binary=join(directory,name+(process.platform==='win32'?'.exe':''));
        if(existsSync(binary))return binary;
      }
    }
  }
}

export function installShell(){
  const existing=installedShell();
  if(existing)return existing;
  console.log('正在为自检下载 Chromium 无头浏览器，仅首次需要联网。');
  const win=process.platform==='win32';
  const args=['exec','--yes','--package=playwright-core@1.66.0','--','playwright-core','install','--only-shell','chromium'];
  const result=spawnSync(win?'npm.cmd':'npm',args,{shell:win,stdio:'inherit',windowsHide:true,env:{...process.env,PLAYWRIGHT_BROWSERS_PATH:folder}});
  if(result.error)throw result.error;
  const binary=installedShell();
  if(result.status!==0||!binary)throw Error('浏览器未准备好。请检查网络和 npm，或用 CHROME_BIN 指定可执行文件。');
  return binary;
}
