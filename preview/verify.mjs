import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {browser} from '../tests/helpers/browser-layouts.mjs';
import {installShell} from './browser.mjs';

function run(args,executable){
  const result=spawnSync(process.execPath,args,{
    cwd:fileURLToPath(new URL('../',import.meta.url)),stdio:'inherit',windowsHide:true,
    env:executable?{...process.env,CHROME_BIN:executable}:process.env
  });
  if(result.error)throw result.error;
  if(result.status!==0)throw Error('请看上方未通过的检查。');
}

try{
  if(process.argv.includes('--install')){
    installShell();
    console.log('独立无头浏览器已就绪。');
  }else{
    run(['preview/server.mjs','--check']);
    const executable=browser||installShell();
    run(['preview/server.mjs','--headless'],executable);
    run(['--test','--test-concurrency=2'],executable);
    console.log('已通过地区包、三种界面与交接测试。');
  }
}catch(error){
  console.error('自检未完成 · '+error.message);
  process.exitCode=1;
}
