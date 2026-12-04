// Renders build/icon.png (1024px) from the same code the app uses for its Dock icon.
const { app } = require('electron');
const fs = require('fs');
const path = require('path');
app.whenReady().then(() => {
  const { appIcon } = require('../src/main/icon');
  fs.writeFileSync(path.join(__dirname, 'icon.png'), appIcon(1024).toPNG());
  console.log('wrote build/icon.png');
  app.quit();
});
