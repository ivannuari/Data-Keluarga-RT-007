var fs = require("fs");
var path = require("path");

var root = path.resolve(__dirname, "..");
var outDir = path.join(root, "www");
var files = [
  "index.html",
  "app.js",
  "style.css",
  "config.js",
  "logo.png",
  "header-bg.svg",
  "header-bg.jpg",
  "header-bg.png"
];

fs.rmSync(outDir, { recursive: true, force: true });
fs.mkdirSync(outDir, { recursive: true });

files.forEach(function (name) {
  var src = path.join(root, name);
  if (fs.existsSync(src)) {
    fs.copyFileSync(src, path.join(outDir, name));
  }
});

var assetsSrc = path.join(root, "assets");
if (fs.existsSync(assetsSrc)) {
  fs.cpSync(assetsSrc, path.join(outDir, "assets"), { recursive: true });
}

console.log("Synced web assets to www/");
