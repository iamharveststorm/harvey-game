const fs = require('node:fs');
const path = require('node:path');

const gameDir = __dirname;
const output = path.join(gameDir, 'Харви — Остаточный сигнал.html');
let html = fs.readFileSync(path.join(gameDir, 'index.html'), 'utf8');
const css = fs.readFileSync(path.join(gameDir, 'styles.css'), 'utf8');
html = html.replace('<link rel="stylesheet" href="styles.css">', () => `<style>\n${css}\n</style>`);
html = html.replace(/<script src="([^"]+)"><\/script>/g, (tag, source) => {
  const code = fs.readFileSync(path.resolve(gameDir, source), 'utf8').replace(/<\/script/gi, '<\\/script');
  return `<script>\n${code}\n</script>`;
});
const temporary = `${output}.${process.pid}.tmp`;
try {
  fs.writeFileSync(temporary, html, 'utf8');
  fs.renameSync(temporary, output);
} finally {
  fs.rmSync(temporary, { force: true });
}
console.log(`${output} (${fs.statSync(output).size} bytes)`);
