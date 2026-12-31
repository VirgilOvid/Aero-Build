import { _electron as electron } from "playwright-core";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { skipSetup } from "./first-start.mjs";

const dir = mkdtempSync(join(tmpdir(), "aero-mini-check-"));
mkdirSync("mini-shots", { recursive: true });
const app = await electron.launch({ executablePath: process.env.AERO_EXECUTABLE, args: ["--mute-audio"],
  env: { ...process.env, AERO_TEST: dir }, chromiumSandbox: true, timeout: 35000 });
const errors = [];
const inspect = () => app.evaluate(({ BrowserWindow }) => {
  const win = BrowserWindow.getAllWindows().find(w => w.isAlwaysOnTop());
  return { ...win.getBounds(), opacity: win.getOpacity(), resizable: win.isResizable(), max: win.isMaximized() };
});
const main = await app.firstWindow({timeout: 25000});
const button = (page, name) => page.getByRole("button", {name, exact:true}).first();
main.setDefaultTimeout(15000);
main.on("pageerror", err => errors.push(err.message));
let mini;
try {
  await skipSetup(main);
  await main.locator('[data-pad-page="settings"]').first().click();
  await button(main.getByRole('group',{name:'Settings',exact:true}), 'Ride').click();
  const slider=main.getByRole('slider',{name:'Mini player opacity'});
  assert.equal(await slider.inputValue(),'95');
  await slider.press('ArrowLeft');
  await main.waitForFunction(async () => (await window.aero.displays()).config.miniOpacity===94);
  await main.locator('[data-pad-page="today"]').first().click();
  await button(main,'Start ride').click();
  await button(main.getByRole("dialog",{name:"Feeling today?"}),"Skip").click();
  const open = async () => {
    const created = app.waitForEvent("window",{timeout:12000});
    await button(main,"Mini").click();
    mini=await created;
    mini.setDefaultTimeout(6000);
    mini.on("pageerror", err => errors.push(err.message));
    await mini.locator('.mini-grip').waitFor();
  };
  await open();
  console.log("initial",await inspect());
  assert.ok(Math.abs((await inspect()).opacity - 0.94)<0.01);
  const allIssues=[];
  for(const [width,height,layout] of [[960,118,'strip'],[784,230,'stack'],[552,340,'chart'],[350,108,'compact'],[396,520,'pip']]){
    await app.evaluate(({ BrowserWindow }, bounds) => BrowserWindow.getAllWindows().find(x=>x.isAlwaysOnTop()).setBounds(bounds), {x:22,y:30,width,height});
    await mini.locator('[data-layout="'+layout+'"]').waitFor();
    await mini.waitForTimeout(250);
    const issues=await mini.evaluate(() => {
      const problems=[];
      const css=el=>getComputedStyle(el).getPropertyValue('-webkit-app-region')||getComputedStyle(el).getPropertyValue('app-region');
      if(css(document.querySelector('.mini-grip'))!=='drag')problems.push('no grip');
      for(const el of document.querySelectorAll('button'))if(css(el)==='drag')problems.push('draggable control');
      for(const el of document.querySelectorAll('.mini-card,.mini-keys,.mini-expand,.mini-grip')) {
        const r=el.getBoundingClientRect();
        if(r.bottom>innerHeight+1||r.right>innerWidth+1||r.width===0||r.height===0)problems.push(el.className);
      }
      for(const el of document.querySelectorAll('.mini-card b,.mini-card small,.mini-card span,.mini-keys button')) {
        if(!el.offsetWidth)continue;
        const r=el.getBoundingClientRect(), b=el.parentElement.getBoundingClientRect();
        if(r.left<b.left-1||r.right>b.right+1||r.top<b.top-1||r.bottom>b.bottom+1||el.scrollWidth>el.clientWidth+1&&el.tagName!=='SMALL')problems.push([el.parentElement.className,el.innerText,el.scrollWidth,el.clientWidth]);
      }
      return problems;
    });
    console.log(layout,await inspect(),issues);
    await mini.screenshot({path:'mini-shots/'+layout+'.png'});
    if(issues.length)allIssues.push({layout,issues});
  }
  const initial=await inspect();
  assert.equal(initial.resizable,true);
  assert.equal(initial.max,false);
  await button(mini,'Adjust intensity').click();
  await button(mini,'5% harder').click();
  await button(mini,'Intensity 105%, back to 100%').click();
  await button(mini,'Close intensity controls').click();
  const before=await mini.locator('.mini-total b').innerText();
  await button(mini,'Add one minute').click();
  assert.notEqual(await mini.locator('.mini-total b').innerText(),before);
  const grip=await mini.locator('.mini-grip').boundingBox();
  const cx=grip.x+grip.width/2, cy=grip.y+grip.height/2;
  await mini.mouse.move(cx,cy);
  await mini.mouse.down();
  await mini.mouse.move(cx+100,cy+65,{steps:50});
  await mini.mouse.up();
  const after=await inspect();
  console.log("synthetic gesture",initial,after);
  assert.deepEqual([initial.width,initial.height],[after.width,after.height]);
  await app.evaluate(({BrowserWindow})=>{
    const win=BrowserWindow.getAllWindows().find(w=>w.isAlwaysOnTop());
    for(let i=0;i<36;i++)win.setPosition(40+i,40+i);
  });
  await mini.waitForTimeout(600);
  const moved=await inspect();
  assert.deepEqual([moved.width,moved.height],[initial.width,initial.height]);
  await mini.close();
  await open();
  const restored=await inspect();
  console.log("restored",restored);
  assert.deepEqual(restored,moved);
  assert.deepEqual(errors,[]);
  assert.deepEqual(allIssues,[]);
} catch(e) {
  console.error(e,errors);
  await (mini && !mini.isClosed()?mini:main).screenshot({path:'mini-shots/error.png',timeout:3000}).catch(()=>{});
  throw e;
} finally {
  await app.evaluate(({app})=>app.exit(0)).catch(()=>{});
}
