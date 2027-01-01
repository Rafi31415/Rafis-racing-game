import fs from 'node:fs';
import path from 'node:path';

const rootDir = process.cwd();
const distDir = path.join(rootDir, 'dist');
const outFile = path.join(rootDir, 'Rafis-Racing-Standalone.html');

const htmlPath = path.join(distDir, 'index.html');
if (!fs.existsSync(htmlPath)) {
  console.error('dist/index.html not found. Run "npm run build" first.');
  process.exit(1);
}

let html = fs.readFileSync(htmlPath, 'utf8');

// Inline CSS files referenced by <link rel="stylesheet" href="...">
html = html.replace(/<link[^>]+rel=["']stylesheet["'][^>]+href=["']([^"']+)["'][^>]*>/gi, (match, href) => {
  const rel = href.replace(/^\.?\//, '');
  const cssPath = path.join(distDir, rel);
  if (!fs.existsSync(cssPath)) return match;
  const css = fs.readFileSync(cssPath, 'utf8');
  return `<style>\n${css}\n</style>`;
});

// Inline CarConcept.glb as a runtime Blob URL so file:// double-click never hits CORS
const glbPath = path.join(distDir, 'models', 'CarConcept.glb');
let glbBootstrap = '';
if (fs.existsSync(glbPath)) {
  const glbBase64 = fs.readFileSync(glbPath).toString('base64');
  glbBootstrap = `<script>
(function () {
  const b64 = "${glbBase64}";
  const binStr = atob(b64);
  const bytes = new Uint8Array(binStr.length);
  for (let i = 0; i < binStr.length; i++) bytes[i] = binStr.charCodeAt(i);
  const blobUrl = URL.createObjectURL(new Blob([bytes], { type: "model/gltf-binary" }));
  window.__EMBEDDED_CAR_GLB_URL__ = blobUrl;

  const origFetch = window.fetch ? window.fetch.bind(window) : null;
  if (origFetch) {
    window.fetch = function (input, init) {
      const url = typeof input === "string" ? input : (input && input.url) || "";
      if (url.includes("CarConcept.glb")) {
        return origFetch(blobUrl, init);
      }
      return origFetch(input, init);
    };
  }

  const origXhrOpen = window.XMLHttpRequest && XMLHttpRequest.prototype.open;
  if (origXhrOpen) {
    XMLHttpRequest.prototype.open = function (method, url) {
      const args = Array.prototype.slice.call(arguments);
      if (typeof url === "string" && url.includes("CarConcept.glb")) {
        args[1] = blobUrl;
      }
      return origXhrOpen.apply(this, args);
    };
  }
})();
</script>`;
}

// Inline JS module script referenced by <script type="module" ... src="...">
html = html.replace(/<script[^>]+src=["']([^"']+)["'][^>]*><\/script>/gi, (match, src) => {
  const rel = src.replace(/^\.?\//, '');
  const jsPath = path.join(distDir, rel);
  if (!fs.existsSync(jsPath)) return match;
  let js = fs.readFileSync(jsPath, 'utf8');
  // Prevent accidental </script> termination inside bundled JS
  js = js.replace(/<\/script>/gi, '<\\/script>');
  // Redirect CarConcept.glb path directly to embedded Blob URL if present
  js = js.replace(/([`"'])\.\/models\/CarConcept\.glb\1/g, '(window.__EMBEDDED_CAR_GLB_URL__||"./models/CarConcept.glb")');
  js = js.replace(/([`"'])models\/CarConcept\.glb\1/g, '(window.__EMBEDDED_CAR_GLB_URL__||"./models/CarConcept.glb")');
  return `<script type="module">\n${js}\n</script>`;
});

// Inject GLB bootstrap before the module script
if (glbBootstrap) {
  html = html.replace('</head>', `${glbBootstrap}\n</head>`);
}

fs.writeFileSync(outFile, html, 'utf8');
const mb = (fs.statSync(outFile).size / (1024 * 1024)).toFixed(2);
console.log(`Created ${outFile} (${mb} MB)`);
