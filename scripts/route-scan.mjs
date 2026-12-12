import assert from 'node:assert/strict';
import { existsSync, mkdirSync } from 'node:fs';
import path from 'node:path';

import { chromium } from 'playwright-core';

const root = path.resolve(process.argv[2] || 'out');
const captures = process.argv[3];
const origin = 'https://quantistes.test';
const browser = await chromium.launch(process.env.CHROME_BIN
  ? { executablePath: process.env.CHROME_BIN } : { channel: 'chrome' });

try {
  const page = await browser.newPage({
    viewport: { width: 1440, height: 960 }, locale: 'it-IT', timezoneId: 'Europe/Rome', reducedMotion: 'reduce',
  });
  // Exercise the actual export with a private test origin and no external requests.
  await page.route('**/*', route => {
    const url = new URL(route.request().url());
    if (url.origin !== origin) return route.abort();
    const file = url.pathname === '/' ? 'index.html' : decodeURIComponent(url.pathname.slice(1));
    const asset = path.resolve(root, file);
    if (!asset.startsWith(root + path.sep) || !existsSync(asset)) return route.fulfill({ status: 404 });
    return route.fulfill({ path: asset });
  });
  const log = [];
  page.on('pageerror',err=>{log.push(err.message);console.error(err.message)});
  await page.goto(origin+'/#/path/history');
  await page.locator('.qt-study[data-study="history"]').waitFor();
  await page.waitForFunction(()=>window.QuantistesFlatDesk?.catalog().length);
  await page.evaluate(()=>document.fonts.ready);
  await page.waitForTimeout(600);
  if(captures)mkdirSync(captures,{recursive:true});
  const catalog=await page.evaluate(()=>QuantistesFlatDesk.catalog());
  assert.equal(new Set(catalog.map(t=>t.id)).size,32);
  for(const width of (process.env.W || '1440,390').split(',').map(Number)){
    await page.setViewportSize({width,height:width>=3800?2160:width>=1440?960:844});
    for(const {stage,id} of catalog){
      await page.evaluate(([stage,id])=>{QuantistesFlatDesk.go(stage,id);window.scrollTo(0,0)},[stage,id]);
      await page.waitForURL(u=>u.hash==='#/'+stage+'/'+id);
      await page.waitForFunction(([stage,id])=>{
        const panel=document.querySelector('[data-q13-panel="'+stage+'"].on');
        return panel?.offsetHeight>80 && window.QuantistesFlatDesk.state().tool===id;
      },[stage,id]);
      await page.evaluate(()=>document.fonts.ready);
      await page.waitForTimeout(280);
      if(captures){
        await page.locator('.qt-study .ql-progress').waitFor({state:'hidden',timeout:45000});
        await page.screenshot({path:path.join(captures,id+'-'+width+'.png')});
      }
      const info=await page.evaluate(([stage,id])=>{
        const panel=document.querySelector('[data-q13-panel="'+stage+'"].on');
        return {id,height:panel.offsetHeight,overflow:document.documentElement.scrollWidth-innerWidth,
          heading:document.querySelector('.qx-function-code').innerText,
          studies:panel.querySelectorAll('.qt-study').length};
      },[stage,id]);
      assert.ok(info.height>80 && info.overflow<=1 && info.heading.length>0, JSON.stringify({width,...info}));
      assert.equal(info.studies,Number(['regime','dynamic-p','signed','surface','flow-hedge','flow-paths','skewfit','distributions','history'].includes(id)),id);
    }
    console.log(catalog.length+' viste verificate a '+width+' px');
  }
  assert.deepEqual(log,[]);
}finally{await browser.close()}
