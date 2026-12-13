import assert from 'node:assert/strict';
import {installedShell} from '../../preview/browser.mjs';
import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { promisify } from 'node:util';

const root = new URL('../../', import.meta.url);
const exec = promisify(execFile);
export const browser = [
  process.env.CHROME_BIN, installedShell(),
  ...[process.env.ProgramFiles, process.env['ProgramFiles(x86)'], process.env.LOCALAPPDATA]
    .filter(Boolean).flatMap(dir => ['Google/Chrome/Application/chrome.exe', 'Microsoft/Edge/Application/msedge.exe'].map(name => join(dir,name))),
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  ...['chrome-headless-shell', 'chromium', 'chromium-browser', 'google-chrome']
    .flatMap(name => (process.env.PATH || '').split(delimiter).map(dir => join(dir, name))),
].find(path => path && existsSync(path));

export const systemBrowser = {skip: browser ? false : '需要 Chrome / Chromium / Edge，可设置 CHROME_BIN'};

export async function runLayoutCheck(t, layouts, moduleImports, check, fixtures = {}, { waitForFrames = Object.keys(fixtures).length > 0, nestedPages = false, height = 0, budget = 10000 } = {}) {
  const profile = await mkdtemp(join(tmpdir(), 'living-japan-layouts-'));
  t.after(() => rm(profile,{recursive:true,force:true,maxRetries:4,retryDelay:150}));
  let finishFrames;
  let pendingFrames = layouts.length;
  const framesDone = new Promise(resolve => { finishFrames = resolve; });
  const server = createServer(async (req,res) => {
    const {pathname} = new URL(req.url,'http://localhost');
    try {
      if (pathname === '/') {
        res.setHeader('Content-Type','text/html; charset=utf-8');
        const widths = {desktop:1100, portrait:560, mobile:340};
        const frames = layouts.map(layout => '<iframe width="'+widths[layout]+'" '+(height?'height="'+height+'"':'')+' src="/ui/'+(layout==='desktop'?'desktop':'portrait')+'.html?layout='+layout+(nestedPages?'&layout-test':'')+'"></iframe>');
        res.write('<!doctype html><body>'+frames.join('')+'<script>onload=async()=>{document.body.textContent=JSON.stringify(await Promise.all(Array.from(frames,w=>w.layoutTestResult||"fixture did not finish")))}</script>');
        // Keep the parent loading until the requested child modules and their asynchronous checks finish.
        if (waitForFrames) await framesDone;
        res.end();
        return;
      }
      if (pathname === '/frame-finished') {
        if (--pendingFrames === 0) finishFrames();
        res.writeHead(204).end();
        return;
      }
      if (Object.hasOwn(fixtures, pathname)) {
        res.writeHead(200, {'Content-Type':'application/json'}).end(JSON.stringify(fixtures[pathname]));
        return;
      }
      if (nestedPages && /^\/data\/japan-land-seams\/[\w-]+\.json\.gz$/.test(pathname)) {
        const source=await readFile(new URL('.'+pathname,root));
        res.writeHead(200,{'Content-Type':'application/octet-stream'}).end(source);
        return;
      }
      if (!/^\/(?:(?:src|ui)\/[\w./-]+\.(?:js|css|html)|data\/[\w/-]+\.js)$/.test(pathname)) { res.writeHead(404).end(); return; }
      let source = await readFile(new URL('.'+pathname,root),'utf8');
      if (pathname.endsWith('.html') && (!nestedPages || new URL(req.url,'http://localhost').searchParams.has('layout-test'))) {
        const script = `<script type="module">${moduleImports}
          window.layoutTestResult = new Promise(resolve => window.addEventListener('load', async () => {
            try { await (${check})(); resolve('ok'); }
            catch (error) { resolve(document.body.dataset.layout + ': ' + error.stack); }
          }))${waitForFrames ? ".finally(()=>fetch('/frame-finished'))" : ''};
        </script>`;
        source = source.replace('<script type="module" src="./controller.js"></script>', () => script);
      }
      res.setHeader('Content-Type', (pathname.endsWith('.html')?'text/html':pathname.endsWith('.css')?'text/css':'text/javascript')+';charset=utf-8');
      res.end(source);
    } catch { res.writeHead(404).end(); }
  });
  await new Promise(resolve => server.listen(0,'127.0.0.1',resolve));
  t.after(() => {server.closeAllConnections(); server.close();});
  const {stdout} = await exec(browser, ['--headless','--no-sandbox','--disable-gpu','--disable-dev-shm-usage','--no-first-run','--disable-extensions',
    '--user-data-dir='+profile,'--virtual-time-budget='+budget,'--dump-dom','http://127.0.0.1:'+server.address().port], {timeout:30000,maxBuffer:2**20});
  const output = stdout.match(/<body>(\[.*?\])<\/body>/s)?.[1];
  assert.ok(output,'Missing layout browser result');
  return JSON.parse(output);
}
