/* Manager Pro 27 — service worker (Phase A : hors ligne, cache versionné).
   Fichier à placer à la racine du repo, à côté de index.html
   (scope : /manager-pro-27/ sur GitHub Pages).
   Il met en cache :
     - index.html et "./" (stale-while-revalidate : servi depuis le cache,
       mis à jour en arrière-plan à chaque visite en ligne) ;
     - supabase-js (jsDelivr) et three.min.js r128 (cdnjs)
       (cache-first, repli réseau, puis mise en cache).
   Le reste (tout est inline dans index.html) passe en direct.
   Le SW ne recharge JAMAIS la page lui-même : le rechargement après
   une mise à jour est proposé par index.html (bandeau) et décidé par
   l'utilisateur.

   =====================================================================
   MISE À JOUR — À LIRE AVANT CHAQUE PUSH :
   À chaque push qui modifie index.html (ou ce fichier), incrémenter
   CACHE_VERSION ci-dessous (mp27-v9 -> mp27-v10 -> ...).
   Au premier chargement après le push, le navigateur détecte le nouveau
   SW, qui installe le NOUVEAU cache et SUPPRIME l'ancien à l'activation
   (skipWaiting + clients.claim). Le nouveau SW s'installe et ATTEND :
   il ne recharge jamais la page lui-même. C'est index.html qui propose
   le rechargement via un bandeau (« Nouvelle version disponible ») ;
   tant que l'utilisateur ne l'accepte pas, l'ancienne version du jeu
   continue de fonctionner normalement. Sans incrémentation, la stratégie
   stale-while-revalidate se met quand même à jour seule, mais seulement
   à la VISITE SUIVANTE (une visite servirait encore l'ancienne version
   pendant que la nouvelle se télécharge en arrière-plan).
   ===================================================================== */
"use strict";

var CACHE_VERSION = "mp27-v12";
var CACHE_PREFIX = "mp27-cache-";
var CACHE_NAME = CACHE_PREFIX + CACHE_VERSION;

var SUPABASE_URL = "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.45.4/dist/umd/supabase.min.js";
var THREE_URL = "https://cdnjs.cloudflare.com/ajax/libs/three.js/r128/three.min.js";
var CORE_URLS = ["./", "./index.html", SUPABASE_URL, THREE_URL];

function isCacheableResponse(res){
  /* Les CDN sont chargés en no-cors par <script> : réponse opaque
     (type "opaque", status 0) — cachable elle aussi. */
  return !!res && (res.ok || res.type === "opaque");
}

self.addEventListener("install", function(event){
  event.waitUntil(
    caches.open(CACHE_NAME).then(function(cache){
      /* Un URL en échec (hors ligne à l'install) ne bloque pas les autres :
         il sera mis en cache au premier fetch réussi. */
      return Promise.all(CORE_URLS.map(function(url){
        return cache.add(url).catch(function(){});
      }));
    }).then(function(){ return self.skipWaiting(); })
  );
});

self.addEventListener("activate", function(event){
  event.waitUntil(
    caches.keys().then(function(keys){
      /* Ne supprimer que NOS anciens caches (préfixe mp27-cache-) :
         l'origine GitHub Pages est partagée avec les autres jeux,
         leurs caches ne doivent pas être effacés. */
      return Promise.all(keys.filter(function(k){
        return k.indexOf(CACHE_PREFIX) === 0 && k !== CACHE_NAME;
      }).map(function(k){
        return caches.delete(k);
      }));
    }).then(function(){ return self.clients.claim(); })
  );
});

self.addEventListener("fetch", function(event){
  var req = event.request;
  if(req.method !== "GET") return;
  var url = req.url;
  if(url === SUPABASE_URL || url === THREE_URL){
    event.respondWith(cacheFirst(req));
    return;
  }
  if(req.mode === "navigate"){
    event.respondWith(staleWhileRevalidate(event, req));
    return;
  }
  /* Tout le reste passe en direct (rien d'autre n'est attendu :
     images, polices et CSS sont inline dans index.html). */
});

function cacheFirst(req){
  return caches.open(CACHE_NAME).then(function(cache){
    return cache.match(req, {ignoreSearch: true}).then(function(hit){
      if(hit) return hit;
      return fetch(req).then(function(res){
        if(isCacheableResponse(res)) cache.put(req, res.clone());
        return res;
      }).catch(function(){
        /* Réseau down + cache vide : erreur HTTP propre (504) plutôt
           qu'un rejet non géré — le <script> échoue comme sans SW,
           sans faire planter le service worker. */
        return new Response("", {status: 504, statusText: "Gateway Timeout"});
      });
    });
  });
}

function staleWhileRevalidate(event, req){
  return caches.open(CACHE_NAME).then(function(cache){
    return cache.match(req, {ignoreSearch: true}).then(function(hit){
      var network = fetch(req).then(function(res){
        if(isCacheableResponse(res)) cache.put(req, res.clone());
        return res;
      }).catch(function(){ return null; });
      /* La mise à jour en arrière-plan doit survivre à la réponse :
         sans waitUntil, le SW peut être arrêté avant la mise en cache. */
      event.waitUntil(network);
      if(hit) return hit;
      return network.then(function(res){
        if(res) return res;
        return cache.match("./index.html", {ignoreSearch: true}).then(function(fallback){
          if(fallback) return fallback;
          /* SW installé mais cache vide et sans réseau : page explicative
             plutôt que l'erreur brute du navigateur. */
          return new Response(
            "<!doctype html><meta charset=\"utf-8\">" +
            "<title>Manager Pro 27 — hors ligne</title>" +
            "<body style=\"font-family:sans-serif;background:#0a0e17;color:#f1f5f9;padding:32px 20px;text-align:center\">" +
            "<h1>Manager Pro 27</h1>" +
            "<p>Connexion requise pour le premier chargement du jeu.<br>" +
            "Reconnecte-toi une fois, puis le jeu restera disponible hors ligne.</p>" +
            "</body>",
            {headers: {"Content-Type": "text/html;charset=utf-8"}}
          );
        });
      });
    });
  });
}
