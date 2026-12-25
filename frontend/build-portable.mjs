import fs from "node:fs";
import { build } from "vite";
import { createHash } from "node:crypto";
const result = await build({
  define: { "process.env.NODE_ENV": '"production"' },
  build: {
    target: "safari16",
    write: false,
    lib: { entry: "portable.tsx", formats: ["iife"], name: "PulseFit" },
    rolldownOptions: { output: { codeSplitting: false } },
  },
});
const out = [result].flat()[0].output;
const js = out.find((f) => f.type === "chunk").code;
const css = out.find((f) => f.fileName.endsWith(".css")).source;
const site = process.env.VITE_JOURNAL_SYNC === "1";
const dir = site ? "../sites/pulsefit-journal/client/" : "dist/pulse/";
fs.mkdirSync(dir, { recursive: true });
const shell = (links) =>
  `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><meta name="theme-color" content="#f5f8fd"><title>PulseFit</title>${links}<style>${css}${site ? ".journal .phone-tabs button{font-size:.875rem}.journal small{font-size:.9rem}.journal select{appearance:none;background-image:linear-gradient(45deg,transparent 50%,#425374 50%),linear-gradient(135deg,#425374 50%,transparent 50%);background-position:calc(100% - 19px) 50%,calc(100% - 13px) 50%;background-size:6px 6px;background-repeat:no-repeat;padding-right:38px}" : ""}</style></head><body class="native"><div id="offline" role="status"></div><div id="root"></div><script>${js.replaceAll("</script", "<\\/script")}</script></body></html>`;
if (!site) fs.writeFileSync("windows/PulseFit.html", shell(""));
if (!site) fs.copyFileSync("windows/PulseFit.html", "dist/PulseFit.html");
const html = shell(
  '<link rel="icon" href="./192.png"><link rel="manifest" href="./app.webmanifest"><link rel="apple-touch-icon" href="./apple.png"><meta name="apple-mobile-web-app-capable" content="yes"><meta name="apple-mobile-web-app-title" content="PulseFit">',
);
fs.writeFileSync(dir + "index.html", html);
const icons = [192, 512].map((n) => ({
  src: n + ".png",
  sizes: n + "x" + n,
  type: "image/png",
}));
fs.writeFileSync(
  dir + "app.webmanifest",
  JSON.stringify({
    name: "PulseFit",
    short_name: "PulseFit",
    display: "standalone",
    start_url: "./",
    scope: "./",
    theme_color: "#f5f8fd",
    background_color: "#f5f8fd",
    icons,
  }),
);
for (const n of ["192", "512", "apple"])
  fs.copyFileSync("windows/" + n + ".png", dir + n + ".png");
const hash = createHash("sha256").update(html).digest("hex").slice(0, 12);
fs.writeFileSync(
  dir + "sw.js",
  `
const name='pulsefit-journal-${hash}'
const paths=['./','./index.html','./apple.png','./192.png','./512.png','./app.webmanifest']
self.addEventListener('install',e=>e.waitUntil((async()=>{
 const cache=await caches.open(name)
 await cache.addAll(paths)
 await self.skipWaiting()
})()))
self.addEventListener('activate',e=>e.waitUntil((async()=>{
 for(const key of await caches.keys())if(key.startsWith('pulsefit-journal-')&&key!==name)await caches.delete(key)
 await self.clients.claim()
})()))
self.addEventListener('fetch',e=>{
 const u=new URL(e.request.url)
 if(e.request.method!=='GET'||!paths.some(p=>new URL(p,self.registration.scope).pathname===u.pathname)||u.origin!==location.origin)return
 e.respondWith(caches.open(name).then(async c=>await c.match(e.request,{ignoreSearch:true})||fetch(e.request)))
})
`,
);
