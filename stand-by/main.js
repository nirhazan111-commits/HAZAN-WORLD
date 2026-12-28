// Older saved copies of the page still ask for this file. Take them to the current page.
let n = 0; try { n = +sessionStorage.getItem('standby.up') || 0; sessionStorage.setItem('standby.up', n + 1) } catch (e) { n = 9 }
const go = () => location.replace('./?r=' + Date.now());
if (n < 3) (async () => { try { for (const k of await caches.keys()) if (k.startsWith('stand-by-')) await caches.delete(k); for (const r of await navigator.serviceWorker.getRegistrations()) if (r.scope.includes('/stand-by/')) await r.unregister() } catch (e) {} go() })();
