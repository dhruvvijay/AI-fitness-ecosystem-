self.addEventListener('install',event=>event.waitUntil(caches.open('static-1').then(c=>c.addAll(['/logo.svg','/run.webp']))))
self.addEventListener('fetch',event=>{
 const u=new URL(event.request.url)
 if(u.origin===location.origin&&['/logo.svg','/run.webp'].includes(u.pathname))event.respondWith(caches.match(event.request).then(r=>r||fetch(event.request)))
})
