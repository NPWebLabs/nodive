// A stand-in mail app. It writes what really happened to a file, so tests never trust NoDive's own word.
const { app, BrowserWindow } = require('electron');
app.setPath('userData', process.env.TARGET_DATA);
app.whenReady().then(() => {
  const w = new BrowserWindow({ x: 60, y: 40, width: 900, height: 620, title: 'Letters', frame: false, webPreferences: { nodeIntegration: true, contextIsolation: false } });
  w.on('page-title-updated', e => e.preventDefault());
  w.loadURL('data:text/html,' + encodeURIComponent(`<body style="font:18px sans-serif;margin:30px;background:#fff"><h2>New letter</h2>
  <p><input id=to placeholder=To style="width:600px;font-size:20px;padding:8px"></p><p><textarea id=body style="width:600px;height:200px;font-size:18px"></textarea></p>
  <button id=send style="font-size:22px;padding:10px 40px">Send</button> <button id=save style="font-size:22px;padding:10px 40px;margin-left:60px">Bold</button><p id=log></p>
  <script>const fs=require('fs'),s={to:'',body:'',sent:0,bold:0};const put=()=>fs.writeFileSync(process.env.TARGET_STATE,JSON.stringify(s));put();
  to.oninput=()=>{s.to=to.value;put()};body.oninput=()=>{s.body=body.value;put()};send.onclick=()=>{s.sent++;log.textContent='Letter sent';put()};save.onclick=()=>{s.bold++;log.textContent='Bold is on '+s.bold;put()}</script>`));
});
