/*
 * Service worker d'Elite Academy (application installable).
 *
 * Choix de confidentialité : aucune page de la plateforme n'est mise en
 * cache. Elles contiennent les données d'un compte (formations, notes,
 * certificats) ; sur un téléphone ou un ordinateur partagé, un autre
 * utilisateur ne doit jamais pouvoir les revoir hors ligne.
 *
 * Ce qui est gardé :
 *  - les fichiers statiques versionnés par Next.js (/_next/static : code,
 *    styles, polices), qui ne changent jamais sous une même adresse ;
 *  - les icônes et la marque ;
 *  - une page « hors ligne », affichée quand une page ne peut pas être
 *    chargée faute de réseau.
 *
 * Tout le reste (pages, API, Supabase, autres domaines) passe directement
 * par le réseau, sans intervention.
 */

// À augmenter à chaque changement de ce fichier ou de la page hors ligne.
const VERSION = "v3";
const CACHE_STATIQUE = `elite-statique-${VERSION}`;
const CACHE_HORS_LIGNE = `elite-hors-ligne-${VERSION}`;
const PAGE_HORS_LIGNE = "/hors-ligne";

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE_HORS_LIGNE)
      .then((cache) =>
        cache.addAll([
          new Request(PAGE_HORS_LIGNE, { cache: "reload" }),
          "/pwa/icone-192.png",
        ]),
      )
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      const gardes = new Set([CACHE_STATIQUE, CACHE_HORS_LIGNE]);
      for (const nom of await caches.keys()) {
        if (nom.startsWith("elite-") && !gardes.has(nom)) await caches.delete(nom);
      }
      if (self.registration.navigationPreload) {
        await self.registration.navigationPreload.enable();
      }
      await self.clients.claim();
    })(),
  );
});

function estStatique(url) {
  return (
    url.pathname.startsWith("/_next/static/") ||
    url.pathname.startsWith("/pwa/") ||
    url.pathname.startsWith("/marque/")
  );
}

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  // Pages : toujours le réseau ; la page « hors ligne » seulement en cas d'échec.
  if (req.mode === "navigate") {
    event.respondWith(
      (async () => {
        try {
          const prechargee = await event.preloadResponse;
          if (prechargee) return prechargee;
          return await fetch(req);
        } catch {
          const cache = await caches.open(CACHE_HORS_LIGNE);
          return (await cache.match(PAGE_HORS_LIGNE)) || Response.error();
        }
      })(),
    );
    return;
  }

  // Fichiers statiques versionnés : le cache d'abord, le réseau sinon.
  if (estStatique(url)) {
    event.respondWith(
      (async () => {
        // Cherche dans tous les caches du site (l'icône de la page hors
        // ligne est rangée avec elle, dès l'installation).
        const garde = await caches.match(req);
        if (garde) return garde;
        const rep = await fetch(req);
        if (rep.ok && rep.type === "basic") {
          const cache = await caches.open(CACHE_STATIQUE);
          cache.put(req, rep.clone());
        }
        return rep;
      })(),
    );
  }
});

// Une nouvelle version demande à prendre la main tout de suite.
self.addEventListener("message", (event) => {
  if (event.data === "activer") self.skipWaiting();
});
