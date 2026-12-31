import { _electron as electron } from "playwright-core";
import {execFileSync} from "node:child_process";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { skipSetup } from "./first-start.mjs";

const dir = mkdtempSync(join(tmpdir(), "aero-mini-check-"));
mkdirSync("mini-shots", { recursive: true });
const app = await electron.launch({ executablePath: join(process.cwd(),"node_modules/electron/dist/electron.exe"), args: [".","--mute-audio","--force-device-scale-factor=" + process.argv[2]],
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
  const state=await main.evaluate(async()=> (await fetch("/api/status",{method:"POST",headers:{"Content-Type":"application/json","X-Aero":"1"},body:"{}"})).json());
  Object.assign(state,{devices:{trainer:"Indoor Bike",power:"Meter",belt:"Belt"},wanted:{trainer:"t",power:"m",belt:"b"},
    raw:{trainer:{watts:177,rpm:75},power:{watts:183,rpm:81},belt:{hr:129}},watts:177,rpm:81,hr:129,kph:20,
    sources:{watts:"trainer",rpm:"power",hr:"belt",kph:"trainer"},features:{erg:true,resistance:true,grade:true},owner:false});
  for(const op of ["status","seek","route","control"])await main.route("**/api/"+op, async r=>{
    if(op==="control")state.owner=r.request().postDataJSON().watts!==null;
    await r.fulfill({json:state})
  });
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
  await main.waitForTimeout(1700);
  await button(main,"Start").click();
  await button(main,"Pause").waitFor();
  await open();
  console.log("initial",await inspect());
  assert.ok(Math.abs((await inspect()).opacity - 0.94)<0.01);

  const setup=await app.evaluate(({BrowserWindow,screen})=>{
    const win=BrowserWindow.getAllWindows().find(w=>w.isAlwaysOnTop());
    win.setBounds({x:25,y:24,width:366,height:353});win.focus();
    return [win.getNativeWindowHandle().readBigUInt64LE(0).toString(),String(process.pid),screen.getPrimaryDisplay().scaleFactor];
  });
  console.log("device scale",setup[2]);
  await mini.locator('[data-layout="pip"]').waitFor();
  await mini.waitForTimeout(500);
  const first=await inspect();
  await mini.screenshot({path:"mini-shots/win-"+process.argv[2]+"-before.png"});
  const startClock=await mini.locator(".mini-total b").innerText();
  const move=async(dx,dy,kind)=>{
    const point=await mini.evaluate(()=>{
      const g=document.querySelector(".mini-grip").getBoundingClientRect();
      return [g.x+g.width/2,g.y+g.height/2,innerWidth,innerHeight];
    });
    execFileSync("python",["tests/mini-mouse.py",...setup.slice(0,2),...point.map(String),String(dx),String(dy),kind],{stdio:"inherit",timeout:15000});
    return inspect();
  };
  for(let i=0;i<3;i++){
    const moved=await move(i===1?-100:100,i===1?-36:36,"grip");
    console.log("drag",i,moved);
    assert.ok(Math.abs(moved.width-first.width)<=1 && Math.abs(moved.height-first.height)<=1,"drag changed the size");
    assert.ok(Math.abs(moved.x-first.x-(i===1?0:100/setup[2]))<=4,"drag did not move horizontally");
  }
  const resized=await move(55,35,'corner');
  console.log('resize',resized);
  assert.ok(resized.width>first.width+20 && resized.height>first.height+10,"resize border failed");
  assert.notEqual(startClock,await mini.locator(".mini-total b").innerText());
  await mini.screenshot({path:"mini-shots/win-"+process.argv[2]+"-after.png"});
  await button(mini,"Pause").click();
  await button(mini,"Resume").waitFor();
  await mini.close();
  await open();
  for(let count=0;count<4;count++){
  const returned=await inspect();
  console.log("reopened",returned);
  for(const key of ["width","height","x","y"])assert.ok(Math.abs(returned[key]-resized[key])<=1,key);
  if(count < 3){await mini.close();await open();}
  }
  assert.deepEqual(errors,[]);
} catch(e) {
  console.error(e,errors);
  await (mini && !mini.isClosed()?mini:main).screenshot({path:'mini-shots/error-'+process.argv[2]+'.png',timeout:3000}).catch(()=>{});
  throw e;
} finally {
  await app.evaluate(({app})=>app.exit(0)).catch(()=>{});
}
