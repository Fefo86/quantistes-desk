import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { gunzipSync } from 'node:zlib';
import { chromium } from 'playwright-core';

const root = path.resolve(process.argv[2] || 'out');
const captures = process.argv[3];
const origin = 'https://quantistes.test';
const sample = readFileSync(new URL('../desk/data/quantistes-flow-embedded.txt', import.meta.url), 'utf8');
const { chainRaw } = JSON.parse(gunzipSync(Buffer.from(sample, 'base64')));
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
  await page.goto(origin);
  const lab=page.locator('.qt-study');
  async function visit(code,id){
    await page.locator('.qx-go:enabled').waitFor();
    await page.keyboard.press('Control+k');
    await page.locator('#qx-command').fill(code);
    await page.locator('#qx-command').press('Enter');
    await page.locator('.qt-study[data-study="'+id+'"]').waitFor();
    assert.equal(await page.locator('.qt-study').count(),1);
    assert.equal(await page.locator('#quant-lab,.qx-lab-launch').count(),0);
    await page.waitForURL(u=>u.hash.endsWith('/'+id));
  }
  const button=(name)=>lab.getByRole('button',{name,exact:true});
  async function complete(){
    await lab.locator('.ql-progress').waitFor({state:'hidden',timeout:60000});
    if(await lab.locator('.ql-error').count())throw Error(await lab.locator('.ql-error').innerText());
  }
  async function capture(name) {
    await page.evaluate(()=>window.scrollTo(0,0));
    await page.evaluate(()=>document.fonts.ready);
    await page.waitForTimeout(170);
    if(captures){
      mkdirSync(captures,{recursive:true});
      await page.screenshot({path:path.join(captures,name+'.png')});
    }
    const layout=await lab.evaluate(el=>[el.clientWidth,el.scrollWidth]);
    assert.ok(layout[1]<=layout[0]+1, name+' overflow '+layout);
  }
  page.setDefaultTimeout(40000);
  await page.waitForFunction(()=>window.QuantistesFlatDesk?.catalog().length);
  await page.locator('#deskChartActions [data-qt-read]').waitFor({state:'attached',timeout:6000});
  await visit('VIX','regime');
  const es=lab.getByRole('table',{name:'Copertura intervalli ES'});
  await es.waitFor();
  assert.ok((await es.innerText()).includes('89,44%'));
  await lab.getByLabel('Campione ES').selectOption('full');
  assert.ok((await es.innerText()).includes('89,71%'));
  assert.ok(!await page.locator('#deskRegimeTable').isVisible());
  await capture('regime');
  await visit('DIST','distributions');
  await lab.getByText('Simula',{exact:true}).waitFor();
  await lab.locator('.ql-stats, .ql-error').first().waitFor();
  await complete();
  await capture('scenari');
  await page.getByRole('button',{name:'Preferito',exact:true}).click();
  assert.equal(await page.locator('.qx-shortcuts [aria-pressed]').getAttribute('aria-pressed'),'true');
  await page.getByRole('button',{name:'Indice ↓'}).click();
  await page.locator('#qx-command').fill('#payoff');
  await page.locator('#qx-command').press('Enter');
  await page.waitForFunction(()=>document.activeElement?.textContent?.startsWith('Premio e payoff'));
  await lab.getByRole('table',{name:'Payoff attualizzato per contratto'}).waitFor();
  await lab.getByLabel('Costi totali · USD').fill('2');
  await lab.getByRole('combobox',{name:'Ingresso',exact:true}).selectOption('sell');
  await lab.getByText('Illimitata',{exact:true}).waitFor();
  if(captures)await page.screenshot({path:path.join(captures,'premio.png')});
  await lab.getByLabel('Lettura della distribuzione').selectOption('gaps');
  const gaps=lab.getByRole('slider',{name:'Differenze di probabilità per soglia'});
  await gaps.waitFor();
  await lab.getByRole('button',{name:'Focus · Differenze di probabilità per soglia'}).click();
  const focus=lab.locator('dialog[open]');
  await focus.getByRole('button',{name:'Aumenta zoom'}).click();
  await focus.getByRole('slider',{name:'Sposta l’intervallo'}).waitFor();
  if(captures)await page.screenshot({path:path.join(captures,'scarti.png')});
  await page.keyboard.press('Escape');
  await focus.waitFor({state:'hidden'});
  await lab.getByLabel('Lettura della distribuzione').selectOption('returns');
  const compare=lab.getByRole('table',{name:'Probabilità e rendimenti dei modelli'});
  console.log(await compare.innerText());
  assert.equal(await compare.locator('tbody tr').count(),4);
  assert.equal(await lab.locator('.qlc-surface:visible svg').count(),2);
  assert.ok(await lab.getByText('Q · CVI verificato').isVisible());
  for(const [width,height] of [[320,740],[390,844],[768,980],[3840,2160],[1440,960]]){
    await page.setViewportSize({width,height});
    await capture('scenari-'+width);
  }
  await button('Rendimenti').click();
  await button('Livelli SPX').click();
  await button('Primo tocco').click();
  await button('Corridoio').click();
  const exported=page.waitForEvent('download');
  await button('Esporta scenari').click();
  const data=JSON.parse(readFileSync(await (await exported).path(),'utf8'));
  assert.ok(data.meta.q && data.meta.p.ess>200 && Math.abs(data.h.stats.fft-data.h.stats.referenceCall)<1e-5);
  assert.equal(data.comparison.rows[0].touch,null);
  await visit('SKEW','skewfit');
  await page.keyboard.press('Control+k');
  assert.ok((await page.locator('#qx-result-0').innerText()).includes('DIST'));
  await page.keyboard.press('Escape');
  await lab.locator('input[type=checkbox]').first().check();
  await button('Calcola smile').click();
  await complete();
  assert.ok(await lab.getByRole('slider',{name:'Volatilità implicita per strike'}).isVisible());
  await capture('skewfit');
  await visit('HEDGE','flow-hedge');
  await lab.getByLabel('Impatto (pb / 1.000)').fill('10');
  await button('Addestra e confronta').click();
  await complete();
  await capture('hedge');
  console.log(await lab.getByRole('table',{name:'Confronto sui percorsi di test'}).innerText());
  await lab.getByLabel('Passo delle greche').fill('12');
  await lab.getByRole('combobox',{name:'Dinamica'}).selectOption('rough');
  const file=lab.locator('input[type=file]:visible');
  await file.setInputFiles({name:'test.csv',mimeType:'text/csv',buffer:Buffer.from('strike,side,qty,iv\n7400,C,8,0.3\n')});
  await button('Addestra e confronta').click();
  await complete();
  assert.ok(await lab.getByRole('table',{name:'Greche per gamba'}).isVisible());
  await visit('PFLOW','flow-paths');
  const csv=await page.evaluate(()=>{
    const F=window.QLFlow;
    const rows=F.parse(F.archiveTemplate(window.QLBridge.days().slice(534,715)));
    return F.template()+rows.map((r,i)=>{
      const last=i===180;
      return [r.cutoff,r.cutoff,r.cutoff,r.spot,last?0:Math.sin(i),last?0:Math.cos(i),last?0:Math.sin(.3*i),
        last?'':r.cutoff.replace('09:45','16:01'),last?'':'archive'].join(',');
    }).join('\n');
  });
  const upload=data=>file.setInputFiles({name:'test-flussi.csv',mimeType:'text/csv',buffer:Buffer.from(data)});
  await upload('invalid');
  await button('Stima e verifica P').click();
  await lab.locator('.ql-error').waitFor();
  await upload(csv);
  await button('Stima e verifica P').click();
  await complete();
  await capture('flow');
  console.log('Solo segnali sintetici nel test di interfaccia');
  const tested=await lab.getByRole('table',{name:'Errori fuori campione'}).innerText();
  assert.equal(await lab.getByRole('table',{name:/Calibrazione delle probabilità/}).locator('tbody tr').count(),5);
  assert.ok(tested.includes('Brier') && !tested.includes('NaN'));
  await page.setViewportSize({width:390,height:844});
  await capture('flow-mobile');
  await visit('HEDGE','flow-hedge');
  await capture('hedge-mobile');
  await visit('HIST','history');
  await lab.getByRole('table',{name:'Risultati storici'}).waitFor();
  const paired=lab.getByRole('table',{name:'Errori appaiati P dinamica'});
  assert.equal(await paired.locator('tbody tr').count(),3);
  await lab.getByLabel('Evento P dinamica').selectOption('touch_down_0p25');
  assert.equal(await paired.locator('tbody tr').count(),5);
  await capture('history-mobile');
  await page.goBack();
  await page.locator('.qt-study[data-study="flow-hedge"]').waitFor();
  await lab.getByRole('table',{name:'Greche per gamba'}).waitFor();
  await page.setViewportSize({width:1440,height:960});
  await visit('PFLOW','flow-paths');
  await lab.getByRole('table',{name:'Variazioni al cutoff attribuite a ciascun segnale'}).waitFor();
  await lab.getByRole('button',{name:/Apri archivio in DIST/}).click();
  await page.locator('.qt-study[data-study="distributions"]').waitFor();
  await lab.getByText('Flussi − base CSV',{exact:false}).first().waitFor({timeout:60000});
  await complete();
  assert.equal(await compare.locator('tbody tr').count(),5);
  assert.equal(await lab.getByRole('table',{name:'Payoff attualizzato per contratto'}).locator('tbody tr').count(),2);
  await capture('flussi-sintetici');
  await visit('HIST','history');
  await lab.getByLabel('Metrica del confronto Q e P09').selectOption('1');
  await lab.getByLabel('Orario del test RV5').selectOption('1');
  await capture('replay');
  await visit('DYN','dynamic-p');
  await button('Verifica RV5 in HIST →').click();
  await page.waitForFunction(()=>document.activeElement?.textContent?.startsWith('Volatilità realizzata a 5 minuti'));
  if(captures)await page.screenshot({path:path.join(captures,'volatilita.png')});
  await page.getByRole('button',{name:'Dati e parametri'}).click();
  await page.locator('#csvFile').setInputFiles({name:'SPXW.csv',mimeType:'text/csv',buffer:Buffer.from(chainRaw)});
  await page.locator('#qxChainReceipt[data-state="loaded"]').waitFor();
  await page.locator('#useSpot').click();
  await page.locator('#calculate').click();
  await page.waitForFunction(()=>!window.Desk.state.busy && !!window.Desk.state.result,null,{timeout:90000});
  if(await page.locator('#q15SettingsClose').isVisible())await page.locator('#q15SettingsClose').click();
  await page.waitForFunction(()=>window.QuantistesFlatDesk?.catalog().length);
  await visit('DIST','distributions');

  await lab.getByRole('combobox',{name:'Sorgente'}).selectOption('desk');

  await button('Simula').click();
  // This real CSV contains an older underlying timestamp than its option quotes.
  await lab.locator('.ql-error').filter({hasText:'fuori finestra'}).waitFor();
  await lab.getByLabel(/Se lo spot manca/).check();
  await button('Simula').click();
  await complete();
  assert.ok(await lab.getByText('Data Hub · P sospesa').isVisible());
  await capture('datahub');
  assert.ok(await lab.locator('.ql-row strong').filter({hasText:/Data Hub · .*SPXW/}).first().isVisible());
  await page.getByRole('button',{name:'Dati e parametri'}).click();
  await page.locator('#settlement').fill('7200');
  await page.waitForFunction(()=>window.Desk?.state?.stale);
  await lab.getByText('Data Hub · P sospesa').waitFor({state:'detached',timeout:6000});
  assert.deepEqual(log,[]);
  console.log('Moduli integrati verificati su archivio, book, flussi di prova e Data Hub');
}finally{await browser.close()}
