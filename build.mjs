#!/usr/bin/env node
// Static site generator for vibewithjudeo.com. No dependencies.
//   node build.mjs                 -> dist/ (production: canonical/OG/sitemap on https://vibewithjudeo.com)
//   SITE_URL=https://x node build.mjs -> same site, absolute URLs on another origin
// Internal links and assets are always RELATIVE, so the same dist/ also browses correctly
// under https://judemfon26.github.io/vibewithjudeo-site/ (the pre-cutover preview).
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const DIST = path.join(ROOT, "dist");
const site = JSON.parse(fs.readFileSync(path.join(ROOT, "content/site.json"), "utf8"));
const SITE_URL = (process.env.SITE_URL || site.siteUrl).replace(/\/$/, "");
const BUILD_DATE = new Date().toISOString().slice(0, 10);
const ADSENSE_CLIENT = site.adsenseClient || "ca-pub-6956651563030013";
const GA4_ID = site.ga4Id || "";

// ---------- data ----------
const yt = Object.fromEntries(
  JSON.parse(fs.readFileSync(path.join(ROOT, "content/youtube.json"), "utf8")).map((v) => [v.id, v])
);
const films = fs
  .readdirSync(path.join(ROOT, "content/films"))
  .filter((f) => f.endsWith(".json"))
  .map((f) => {
    const film = JSON.parse(fs.readFileSync(path.join(ROOT, "content/films", f), "utf8"));
    if (`${film.slug}.json` !== f) throw new Error(`slug/file mismatch in ${f}`);
    if (film.status && film.status !== "published") return { ...film, yt: null, unpublished: true };
    const v = yt[film.id];
    if (!v) throw new Error(`No YouTube metadata for ${film.id} (${f}). Run tools/refresh_youtube.py`);
    if (v.availability !== "public") throw new Error(`${film.id} is not public (${v.availability}); remove ${f}`);
    return { ...film, yt: v };
  })
  .sort((a, b) => ((b.yt?.timestamp) || 0) - ((a.yt?.timestamp) || 0));
const allFilms = films; const publishedFilms = films.filter((f) => !f.unpublished);
const bySlug = Object.fromEntries(publishedFilms.map((f) => [f.slug, f]));
const guidesDir = path.join(ROOT, "content/guides");
const guides = fs.existsSync(guidesDir) ? fs.readdirSync(guidesDir).filter((f) => f.endsWith(".json")).map((f) => {
  const g = JSON.parse(fs.readFileSync(path.join(guidesDir, f), "utf8"));
  if (`${g.slug}.json` !== f) throw new Error(`guide slug/file mismatch in ${f}`);
  return g;
}).sort((a, b) => (b.date || "").localeCompare(a.date || "")) : [];
const guideWords = (g) => g.sections.reduce((n, s) => n + [...(s.paragraphs || []), ...(s.bullets || [])].join(" ").split(/\s+/).filter(Boolean).length, 0);

// ---------- helpers ----------
const esc = (s) =>
  String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const fitTitle = (t) => {
  const clean = String(t ?? "")
    .replace(/\s*(?:\||·)\s*Vibe with Judeo\s*(?:(?:\||·)\s*Vibe with Judeo\s*)?$/i, "")
    .trim();
  const branded = `${clean} · ${site.name}`;
  if (branded.length <= 60) return branded;
  if (clean.length <= 60) return clean;
  return clean.slice(0, 59).replace(/\s+\S*$/, "").replace(/[:|·—–,-]+$/, "").trim();
};
const fitDesc = (d) => {
  const s = String(d ?? "").replace(/\s+/g, " ").trim();
  if (s.length <= 160) return s;
  const cut = s.slice(0, 158).replace(/\s+\S*$/, "").replace(/[,;:\s-]+$/, "");
  return /[.!?]$/.test(cut) ? cut : cut + ".";
};
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const ymd = (d) => ({ y: +d.slice(0, 4), m: +d.slice(4, 6), d: +d.slice(6, 8) });
const longDate = (d) => { const x = ymd(d); return `${x.d} ${MONTHS[x.m - 1]} ${x.y}`; };
const shortDate = (d) => { const x = ymd(d); return `${x.d} ${MONTHS[x.m - 1].slice(0, 3)} ${x.y}`; };
const isoDate = (d) => `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6, 8)}`;
const clock = (s) => {
  s = Math.round(s);
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
  return (h ? `${h}:${String(m).padStart(2, "0")}` : `${m}`) + `:${String(sec).padStart(2, "0")}`;
};
const isoDuration = (s) => {
  s = Math.round(s);
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
  return `PT${h ? h + "H" : ""}${m ? m + "M" : ""}${sec}S`;
};
const minutes = (s) => `${Math.round(s / 60)} min`;
const TOPIC = { expedition: "Expedition", disaster: "Disaster", mystery: "Mystery", money: "Money", people: "People", "true-crime": "True crime", ocean: "Ocean", mountains: "Mountains", science: "Science", history: "History" };
const shortTitle = (f) => f.h1.replace(/:\s*(The|A) (Tribute )?Documentary$/i, "").replace(/: The Documentary$/i, "");
const watchUrl = (id, t) => `https://www.youtube.com/watch?v=${id}${t ? `&t=${Math.round(t)}s` : ""}`;
const abs = (p) => SITE_URL + p;
const uploadIso = (f) => (f.yt.timestamp ? new Date(f.yt.timestamp * 1000).toISOString().replace(/\.\d{3}Z$/, "Z") : isoDate(f.yt.upload_date));
const words = (f) => f.sections.reduce((n, s) => n + [...(s.paragraphs || []), ...(s.bullets || [])].join(" ").split(/\s+/).filter(Boolean).length, 0);

// ---------- components ----------
const picture = (r, slug, { sizes, eager = false, alt = "" }) => `<picture>
<source type="image/webp" srcset="${r}img/films/${slug}-640.webp 640w, ${r}img/films/${slug}-1280.webp 1280w" sizes="${sizes}">
<img src="${r}img/films/${slug}-640.jpg" srcset="${r}img/films/${slug}-640.jpg 640w, ${r}img/films/${slug}-1280.jpg 1280w" sizes="${sizes}" width="1280" height="720" alt="${esc(alt)}" ${eager ? 'fetchpriority="high"' : 'loading="lazy"'} decoding="async">
</picture>`;

const card = (r, f, headingTag = "h3") => `<a class="card" href="${r}films/${f.slug}/">
${picture(r, f.slug, { sizes: "(min-width: 1100px) 340px, (min-width: 640px) 45vw, 100vw" })}
<span class="label">${esc(TOPIC[f.topics[0]] || "Documentary")} · ${clock(f.yt.duration)}</span>
<${headingTag} class="card-title">${esc(shortTitle(f))}</${headingTag}>
<time class="card-date" datetime="${isoDate(f.yt.upload_date)}">${shortDate(f.yt.upload_date)}</time>
</a>`;

const signup = (r, { heading = "Get the case file behind the film", id = "signup" } = {}) => `<section class="signup" aria-labelledby="${id}-h">
<div class="signup-copy">
<p class="label">The Case Files · free</p>
<h2 id="${id}-h">${esc(heading)}</h2>
<p>Free PDFs for the biggest stories on the channel: the timeline, the maps, where the sources disagree, and every source we used. Tick the box if you'd also like our short weekly note when a new film is out.</p>
</div>
<form class="kit-form" action="${esc(site.kitFormAction)}" method="post">
<div class="field"><label for="${id}-fn">First name <span>(optional)</span></label><input id="${id}-fn" type="text" name="fields[first_name]" autocomplete="given-name"></div>
<div class="field"><label for="${id}-em">Email</label><input id="${id}-em" type="email" name="email_address" required autocomplete="email" inputmode="email"></div>
<div class="check"><input id="${id}-wk" type="checkbox" name="tags[]" value="${esc(site.kitWeeklyTagId)}"><label for="${id}-wk">Yes, also send me the weekly Case Files email</label></div>
<button type="submit">Send me the case files</button>
<p class="consent">Free case files and a weekly note. Unsubscribe any time. <a href="${r}privacy/">Privacy notice</a></p>
</form>
</section>`;

const shopBlock = (r) => `<section class="shop-block" aria-labelledby="shop-h">
<img src="${r}img/brand/judeo-archive-lockup.png" width="800" height="138" alt="Judeo Archive, by Vibe with Judeo" loading="lazy" decoding="async">
<div>
<h2 id="shop-h" class="visually-hidden">Judeo Archive store</h2>
<p class="label">Capsule 01 · “Last Seen”</p>
<p>Our own small label: quiet clothing and archive prints made from the case files, with coordinates stitched into cloth and charts redrawn from public survey data. Every piece helps fund the next film.</p>
<p><a class="btn btn-ghost" href="${site.shopUrl}" rel="noopener">Visit the Judeo Archive</a> <a class="text-link" href="${r}shop/">About the capsule</a></p>
</div>
</section>`;

const subscribeBand = () => `<section class="subscribe-band">
<p class="label">On YouTube</p>
<h2>Every film is free on YouTube</h2>
<p>Subscribe on YouTube so the next documentary finds you.</p>
<p><a class="btn" href="${site.subscribeUrl}" rel="noopener">Subscribe on YouTube</a></p>
</section>`;

// ---------- layout ----------
function layout({ urlPath, title, description, body, ogImage, ogType = "website", jsonld = [], extraHead = "", is404 = false, noAds = false }) {
  const depth = is404 ? 0 : urlPath.split("/").filter(Boolean).length;
  const r = "../".repeat(depth);
  const canonical = abs(urlPath);
  const img = ogImage || abs("/img/brand/og-default.jpg");
  const fullTitle = urlPath === "/" ? String(title).trim() : fitTitle(title);
  const fullDesc = fitDesc(description);
  const isNoindex = is404 || /name="robots"[^>]*content="noindex/i.test(extraHead);
  const showAds = !is404 && !noAds && !isNoindex;
  const nav = [["films/", "Films"], ["guides/", "Guides"], ["case-files/", "Case Files"], ["newsletter/", "Newsletter"], ["shop/", "Shop"], ["about/", "About"]]
    .map(([h, t]) => `<a href="${r}${h}"${urlPath.startsWith("/" + h) ? ' aria-current="page"' : ""}>${t}</a>`).join("");
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
${is404 ? `<script>document.write('<base href="'+(/\\.github\\.io$/.test(location.hostname)?'/vibewithjudeo-site/':'/')+'"><link rel="icon" href="favicon.ico">');</script><noscript><base href="/"></noscript>` : ""}
<title>${esc(fullTitle)}</title>
<meta name="description" content="${esc(fullDesc)}">
${is404 ? '<meta name="robots" content="noindex">' : `<link rel="canonical" href="${canonical}">`}
<meta property="og:site_name" content="${esc(site.name)}">
<meta property="og:type" content="${ogType}">
<meta property="og:title" content="${esc(fullTitle)}">
<meta property="og:description" content="${esc(fullDesc)}">
<meta property="og:url" content="${canonical}">
<meta property="og:image" content="${img}">
<meta property="og:image:alt" content="${esc(fullTitle)}">
<meta property="og:locale" content="en_CA">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="${esc(fullTitle)}">
<meta name="twitter:description" content="${esc(fullDesc)}">
<meta name="twitter:image" content="${img}">
<meta name="theme-color" content="#F4F1EB">
${is404 ? `<style>${fs.readFileSync(path.join(ROOT, "static/style.css"), "utf8")}</style>` : `<link rel="icon" href="${r}favicon.ico" sizes="any">
<link rel="icon" type="image/png" sizes="32x32" href="${r}img/brand/favicon-32.png">
<link rel="apple-touch-icon" href="${r}img/brand/apple-touch-icon.png">
<link rel="preload" href="${r}fonts/cormorant-garamond-600.woff2" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="${r}style.css">`}
${showAds ? `<script async src="https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=${ADSENSE_CLIENT}" crossorigin="anonymous"></script>` : ""}
${GA4_ID && !is404 ? `<script async src="https://www.googletagmanager.com/gtag/js?id=${GA4_ID}"></script><script>window.dataLayer=window.dataLayer||[];function gtag(){dataLayer.push(arguments)}gtag('js',new Date());gtag('config','${GA4_ID}',{anonymize_ip:true});</script>` : ""}
${extraHead}${jsonld.map((j) => `<script type="application/ld+json">${JSON.stringify(j).replace(/</g, "\\u003c")}</script>`).join("\n")}
</head>
<body>
<a class="skip" href="#main">Skip to content</a>
<header class="site-header"><div class="wrap">
<a class="wordmark" href="${r || "./"}">Vibe with Judeo</a>
<nav aria-label="Main">${nav}</nav>
</div></header>
<main id="main">
${body}
</main>
<footer class="site-footer"><div class="wrap">
<div><a class="wordmark" href="${r || "./"}">Vibe with Judeo</a><p>Documentaries on real expeditions, disasters, mysteries and money. Made in ${esc(site.city)} by ${esc(site.owner)}.</p></div>
<nav aria-label="Footer">
<a href="${r}films/">All films</a><a href="${r}guides/">Guides</a><a href="${r}topics/">Topics</a><a href="${r}newsletter/">Newsletter</a><a href="${r}case-files/">Case Files</a><a href="${r}shop/">Shop</a><a href="${r}about/">About</a><a href="${r}author/jude-akpan/">Jude Akpan</a><a href="${r}editorial-policy/">Editorial policy</a><a href="${r}contact/">Contact</a><a href="${r}privacy/">Privacy</a><a href="${r}terms/">Terms</a><a href="${site.youtubeChannel}" rel="noopener">YouTube</a>
</nav>
<p class="small">© ${BUILD_DATE.slice(0, 4)} ${esc(site.name)} · <a href="mailto:${site.email}">${site.email}</a></p>
</div></footer>
</body>
</html>
`;
}

const PLAYER_JS = `<script>
(function(){
function play(el,t){var id=el.getAttribute('data-id'),f=document.createElement('iframe');
f.src='https://www.youtube-nocookie.com/embed/'+id+'?autoplay=1&rel=0&start='+(t||0);
f.title=el.getAttribute('data-title');f.className='yt';f.setAttribute('data-id',id);f.setAttribute('data-title',el.getAttribute('data-title'));
f.allow='accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share';f.allowFullscreen=true;f.referrerPolicy='strict-origin-when-cross-origin';
el.replaceWith(f);return f;}
document.addEventListener('click',function(e){
var a=e.target.closest&&e.target.closest('a.lite');
if(a){e.preventDefault();play(a,0);return;}
var c=e.target.closest&&e.target.closest('a[data-t]');
if(c){var p=document.querySelector('a.lite,iframe.yt');if(!p)return;e.preventDefault();
var t=c.getAttribute('data-t');
if(p.tagName==='IFRAME'){p.src='https://www.youtube-nocookie.com/embed/'+p.getAttribute('data-id')+'?autoplay=1&rel=0&start='+t;}else{p=play(p,t);}
p.scrollIntoView({behavior:'smooth',block:'center'});}
});})();
</script>`;

// ---------- pages ----------
const pages = [];
const add = (urlPath, html) => pages.push({ urlPath, html });

// Home
{
  const r = "";
  const latest = publishedFilms.slice(0, site.homeLatestCount);
  const body = `<section class="hero wrap">
<p class="label">Documentaries · Expeditions · Disasters · Mysteries · Money</p>
<h1>Real stories, told from the record</h1>
<p class="lede">Vibe with Judeo is a YouTube channel of narrated documentaries, made in ${esc(site.city)} by ${esc(site.owner)}. Each film follows a real story: an expedition, a disaster, an unsolved mystery or a question about money. We use real footage, let the people involved speak in their own words, and list every source so you can check our work.</p>
<p class="actions"><a class="btn" href="films/${publishedFilms[0].slug}/">Watch the latest film</a> <a class="btn btn-ghost" href="${site.subscribeUrl}" rel="noopener">Subscribe on YouTube</a></p>
</section>
<section class="wrap" aria-labelledby="latest-h">
<div class="section-head"><h2 id="latest-h">Latest films</h2><a class="text-link" href="films/">All ${publishedFilms.length} films</a></div>
<div class="grid">${latest.map((f) => card(r, f)).join("\n")}</div>
</section>
<section class="wrap prose"><h2>Documentaries built to be checked</h2>
<p>Most documentary channels ask you to trust the narration. Vibe with Judeo is built the other way around. Every film on this site comes with a written summary, chapter markers, and a source list you can open yourself, because the stories we cover are exactly the kind where details get repeated until they harden into myth. An explorer's route, a ship's last radio message, a glacier flood, a housing market: each one leaves a record, and the record is where we start.</p>
<p>The channel covers four shelves. <a href="topics/expeditions/">Expeditions</a> follows people who walk, row and climb further than seems reasonable, from Karl Bushby's decades-long walk home to Ash Dykes in the Congo Basin. <a href="topics/disasters/">Disasters</a> looks at what actually happened when ships, glaciers and weather turned deadly, and what the investigations found afterwards. <a href="topics/mysteries/">Mysteries</a> takes the famous unanswered questions, including the search for Amelia Earhart at Nikumaroro, and separates evidence from legend. <a href="topics/money/">Money</a> follows the numbers behind the headlines, starting with Metro Vancouver's unsold condos.</p>
<p>New films are researched, written and narrated by <a href="author/jude-akpan/">Jude Akpan</a> in Vancouver, Canada. Our <a href="editorial-policy/">editorial policy</a> explains how sources are chosen, how uncertainty is labelled, and how corrections are handled. If you want the research behind a film rather than just the film, the free <a href="case-files/">Case Files</a> PDFs collect the timeline, maps and conflicting accounts in one place. Read the <a href="guides/">guides behind the films</a>, join the <a href="newsletter/">weekly newsletter</a>, or start with the <a href="films/">full film archive</a>, or pick a shelf above and work through it.</p></section>
<div class="wrap">${signup(r, { heading: "The Case Files", id: "home-signup" })}</div>
<div class="wrap">${shopBlock(r)}</div>
<div class="wrap">${subscribeBand()}</div>`;
  add("/", layout({
    urlPath: "/",
    title: "Vibe with Judeo · Expeditions, Disasters & Mysteries",
    description: "Narrated documentaries on real expeditions, disasters, mysteries and money, with sources for every film. Watch free and read the Case Files.",
    body,
    jsonld: [
      { "@context": "https://schema.org", "@type": "Organization", "@id": abs("/#org"), name: site.name, url: abs("/"), logo: abs("/img/brand/icon-512.png"), email: site.email, sameAs: [site.youtubeChannel, `https://www.youtube.com/channel/${site.channelId}`, site.shopUrl] },
      { "@context": "https://schema.org", "@type": "WebSite", "@id": abs("/#website"), name: site.name, url: abs("/"), publisher: { "@id": abs("/#org") } },
    ],
  }));
}

// Films index
{
  const r = "../";
  const body = `<section class="wrap page-head">
<p class="label">The films</p>
<h1>Documentary films</h1>
<p class="lede">Every long-form documentary on the channel, newest first. Each page has the full film, a written summary, the chapters and the sources.</p>
</section>
<section class="wrap prose"><p>This archive collects every long-form Vibe with Judeo documentary in one place, newest first. Each film page is more than a video embed: you will find a written summary of the story, chapter markers that jump to the moment you want, and the sources behind the narration, so a claim made in the film can be checked against the record it came from.</p>
<p>If you are new here, start by shelf. <a href="../topics/expeditions/">Expeditions</a> is for journeys measured in years and continents. <a href="../topics/disasters/">Disasters</a> covers wrecks, floods and extreme weather, told through investigations rather than spectacle. <a href="../topics/mysteries/">Mysteries</a> works through the unanswered questions people argue about, with evidence and legend kept apart. <a href="../topics/money/">Money</a> follows housing, markets and the numbers behind the headlines. People-focused films, from mountaineers to explorers, are woven through all four shelves.</p>
<p>Every film is free to watch on YouTube, and the biggest stories also have a free <a href="../case-files/">Case File</a> PDF with the full timeline and maps. How the films are researched, and how mistakes are corrected, is set out in our <a href="../editorial-policy/">editorial policy</a>. The channel is made by <a href="../author/jude-akpan/">Jude Akpan</a> in Vancouver, Canada.</p></section>
<section class="wrap"><div class="grid">${publishedFilms.map((f) => card(r, f, "h2")).join("\n")}</div></section>
<div class="wrap">${signup(r, { id: "films-signup" })}</div>`;
  add("/films/", layout({
    urlPath: "/films/",
    title: "Documentary Films · Vibe with Judeo",
    description: `All ${publishedFilms.length} Vibe with Judeo documentaries: Amelia Earhart, Karl Bushby, Everest, North Sentinel, the Congo Basin, El Niño and more, each with sources.`,
    body,
    jsonld: [{
      "@context": "https://schema.org", "@type": "ItemList",
      itemListElement: publishedFilms.map((f, i) => ({ "@type": "ListItem", position: i + 1, url: abs(`/films/${f.slug}/`), name: f.h1 })),
    }],
  }));
}

// Map each film slug to its matching deep-dive guide(s) for bi-directional internal linking
const guidesByFilm = {};
for (const g of guides) {
  for (const s of g.films || []) {
    (guidesByFilm[s] = guidesByFilm[s] || []).push(g);
  }
}

// Film pages
for (const f of films) {
  const r = "../../";
  if (f.unpublished) {
    const urlPath = `/films/${f.slug}/`;
    const sections = f.sections.map((s) => `<h2>${esc(s.heading)}</h2>\n${(s.paragraphs || []).map((p) => `<p>${esc(p)}</p>`).join("\n")}`).join("\n");
    const sourcesHtml = `<section class="sources" aria-labelledby="src-h"><h2 id="src-h">Sources &amp; further reading</h2><ul>${f.sources.map((s) => s.url ? `<li><a href="${esc(s.url)}" rel="noopener">${esc(s.label)}</a></li>` : `<li>${esc(s.label)}</li>`).join("")}</ul></section>`;
    const rel = publishedFilms.slice(0, 3);
    const body = `<article class="film"><div class="wrap narrow"><nav class="crumbs" aria-label="Breadcrumb"><a href="${r}">Home</a> <span aria-hidden="true">/</span> <a href="${r}films/">Films</a></nav><p class="label">${f.topics.map((t) => esc(TOPIC[t] || t)).join(" · ")} · Pre-release research note</p><h1>${esc(f.h1)}</h1><p class="dek">${esc(f.dek)}</p><aside class="notice" role="note">${esc(f.status_note || "Pre-release research companion.")}</aside><div class="writeup">${sections}</div>${sourcesHtml}${signup(r, { id: "film-signup" })}${shopBlock(r)}</div><section class="wrap related" aria-labelledby="rel-h"><h2 id="rel-h">More films</h2><div class="grid">${rel.map((o) => card(r, o, "h3")).join("\n")}</div></section></article>`;
    const crumbs = { "@context": "https://schema.org", "@type": "BreadcrumbList", itemListElement: [{ "@type": "ListItem", position: 1, name: "Home", item: abs("/") }, { "@type": "ListItem", position: 2, name: "Films", item: abs("/films/") }, { "@type": "ListItem", position: 3, name: f.h1, item: abs(urlPath) }] };
    const article = { "@context": "https://schema.org", "@type": "Article", headline: f.h1, description: f.meta_description, image: abs("/img/brand/og-default.jpg"), author: { "@type": "Person", name: site.owner, url: abs("/author/jude-akpan/") }, publisher: { "@type": "Organization", name: site.name, url: abs("/"), logo: { "@type": "ImageObject", url: abs("/img/brand/icon-512.png") } }, mainEntityOfPage: abs(urlPath), inLanguage: "en" };
    add(urlPath, layout({ urlPath, title: f.seo_title, description: f.meta_description, body, jsonld: [article, crumbs], extraHead: '<meta name="robots" content="noindex">\n', noAds: true }));
    continue;
  }
  const v = f.yt;
  const urlPath = `/films/${f.slug}/`;
  const chapters = v.chapters || [];
  const related = [];
  for (const s of f.related_hint || []) if (bySlug[s] && s !== f.slug && !related.includes(bySlug[s])) related.push(bySlug[s]);
  for (const o of publishedFilms) if (related.length < 3 && o !== f && !related.includes(o) && o.topics.some((t) => f.topics.includes(t))) related.push(o);
  for (const o of publishedFilms) if (related.length < 3 && o !== f && !related.includes(o)) related.push(o);
  const rel3 = related.slice(0, 3);

  const sections = f.sections.map((s) => `<h2>${esc(s.heading)}</h2>
${(s.paragraphs || []).map((p) => `<p>${esc(p)}</p>`).join("\n")}${s.bullets ? `<ul>${s.bullets.map((b) => `<li>${esc(b)}</li>`).join("")}</ul>` : ""}`).join("\n");

  const chapterHtml = chapters.length ? `<section class="chapters" aria-labelledby="ch-h"><h2 id="ch-h">Chapters</h2><ol>${chapters.map(([t, name]) =>
    `<li><a href="${watchUrl(v.id, t)}" data-t="${Math.round(t)}"><span class="ts">${clock(t)}</span> ${esc(name)}</a></li>`).join("")}</ol></section>` : "";

  const sourcesHtml = `<section class="sources" aria-labelledby="src-h"><h2 id="src-h">Sources &amp; further reading</h2><ul>${f.sources.map((s) =>
    s.url ? `<li><a href="${esc(s.url)}" rel="noopener">${esc(s.label)}</a></li>` : `<li>${esc(s.label)}</li>`).join("")}</ul>
<p class="small">The full source list and credits are in the <a href="${watchUrl(v.id)}" rel="noopener">video description on YouTube</a>.</p></section>`;

  const notice = site.notices?.[f.slug] ? `<aside class="notice" role="note">${site.notices[f.slug]}</aside>` : "";
  const ogImg = abs(`/img/films/${f.slug}-1280.jpg`);
  const matchingGuides = guidesByFilm[f.slug] || [];
  const guideCallout = matchingGuides.length
    ? `<aside class="notice" role="note"><strong>Go deeper:</strong> ${matchingGuides.map((g) => `<a href="${r}guides/${g.slug}/">${esc(g.h1)}</a> (${guideWords(g).toLocaleString()} words)`).join(" · ")}</aside>`
    : "";
  const body = `<article class="film">
<div class="wrap narrow">
<nav class="crumbs" aria-label="Breadcrumb"><a href="${r}">Home</a> <span aria-hidden="true">/</span> <a href="${r}films/">Films</a></nav>
<p class="label">${f.topics.map((t) => esc(TOPIC[t] || t)).join(" · ")} · ${minutes(v.duration)} · <time datetime="${isoDate(v.upload_date)}">${longDate(v.upload_date)}</time></p>
<h1>${esc(f.h1)}</h1>
<p class="dek">${esc(f.dek)}</p>
<p class="small">By <a href="${r}author/jude-akpan/">Jude Akpan</a> · Filed under ${f.topics.filter((t)=>["expedition","disaster","mystery","money"].includes(t)).map((t)=>`<a href="${r}topics/${{expedition:"expeditions",disaster:"disasters",mystery:"mysteries",money:"money"}[t]}/">${TOPIC[t]}</a>`).join(", ") || `<a href="${r}topics/">Topics</a>`} · <a href="${r}editorial-policy/">How we source our films</a></p>
${notice}
</div>
<div class="wrap player-wrap">
<div class="player"><a class="lite" href="${watchUrl(v.id)}" data-id="${v.id}" data-title="${esc(v.title)}" aria-label="Play the film: ${esc(v.title)}">
${picture(r, f.slug, { sizes: "(min-width: 980px) 940px, 100vw", eager: true })}
<span class="play" aria-hidden="true"></span></a></div>
<p class="player-meta"><span>On YouTube: “${esc(v.title)}”</span> <a class="text-link" href="${watchUrl(v.id)}" rel="noopener">Watch on YouTube</a> <a class="text-link" href="${site.subscribeUrl}" rel="noopener">Subscribe</a></p>
</div>
<div class="wrap narrow">
${guideCallout}
<div class="writeup">
${sections}
</div>
${chapterHtml}
${sourcesHtml}
${signup(r, { id: "film-signup" })}
${shopBlock(r)}
</div>
<section class="wrap related" aria-labelledby="rel-h"><h2 id="rel-h">More films</h2><div class="grid">${rel3.map((o) => card(r, o, "h3")).join("\n")}</div></section>
</article>
${PLAYER_JS}`;

  const video = {
    "@context": "https://schema.org", "@type": "VideoObject",
    name: v.title, description: f.meta_description,
    thumbnailUrl: [ogImg, `https://i.ytimg.com/vi/${v.id}/maxresdefault.jpg`],
    uploadDate: uploadIso(f), duration: isoDuration(v.duration),
    embedUrl: `https://www.youtube.com/embed/${v.id}`, contentUrl: watchUrl(v.id),
    publisher: { "@type": "Organization", name: site.name, url: abs("/"), logo: { "@type": "ImageObject", url: abs("/img/brand/icon-512.png") } },
    inLanguage: "en",
  };
  if (chapters.length) {
    video.hasPart = chapters.map(([t, name], i) => ({
      "@type": "Clip", name, startOffset: Math.round(t),
      endOffset: Math.round(i + 1 < chapters.length ? chapters[i + 1][0] : v.duration), url: watchUrl(v.id, t),
    }));
  }
  const crumbs = {
    "@context": "https://schema.org", "@type": "BreadcrumbList",
    itemListElement: [
      { "@type": "ListItem", position: 1, name: "Home", item: abs("/") },
      { "@type": "ListItem", position: 2, name: "Films", item: abs("/films/") },
      { "@type": "ListItem", position: 3, name: f.h1, item: abs(urlPath) },
    ],
  };
  const filmArticle = {
    "@context": "https://schema.org", "@type": "Article",
    headline: f.h1, description: fitDesc(f.meta_description), image: ogImg,
    datePublished: uploadIso(f), dateModified: uploadIso(f),
    author: { "@type": "Person", name: site.owner, url: abs("/author/jude-akpan/") },
    publisher: { "@type": "Organization", name: site.name, url: abs("/"), logo: { "@type": "ImageObject", url: abs("/img/brand/icon-512.png") } },
    mainEntityOfPage: abs(urlPath), inLanguage: "en",
  };
  add(urlPath, layout({
    urlPath, title: f.seo_title, description: f.meta_description, body,
    ogImage: ogImg, ogType: "video.other", jsonld: [video, filmArticle, crumbs],
    extraHead: `<meta property="og:video:url" content="https://www.youtube.com/embed/${v.id}">\n<meta property="video:duration" content="${Math.round(v.duration)}">\n<meta property="video:release_date" content="${uploadIso(f)}">\n`,
  }));
}

// Simple content pages
function simple(urlPath, { title, description, label, h1, html, after = "", noindex = false, refresh = "" }) {
  const crumbs = { "@context": "https://schema.org", "@type": "BreadcrumbList", itemListElement: [{ "@type": "ListItem", position: 1, name: "Home", item: abs("/") }, { "@type": "ListItem", position: 2, name: h1, item: abs(urlPath) }] };
  const page = urlPath === "/author/jude-akpan/"
    ? { "@context": "https://schema.org", "@type": "ProfilePage", url: abs(urlPath), mainEntity: { "@type": "Person", name: site.owner, url: abs(urlPath), jobTitle: "Documentary creator", homeLocation: { "@type": "Place", name: site.city + ", Canada" }, sameAs: [site.youtubeChannel] } }
    : { "@context": "https://schema.org", "@type": urlPath === "/about/" ? "AboutPage" : urlPath === "/contact/" ? "ContactPage" : "WebPage", name: h1, description, url: abs(urlPath), isPartOf: { "@id": abs("/#website") }, author: { "@type": "Person", name: site.owner, url: abs("/author/jude-akpan/") } };
  add(urlPath, layout({ urlPath, title, description, noAds: noindex || !!refresh, jsonld: noindex ? [] : [page, crumbs], extraHead: (noindex ? '<meta name="robots" content="noindex">\n' : "") + (refresh ? `<meta http-equiv="refresh" content="1; url=${esc(refresh)}">\n` : ""), body: `<div class="wrap narrow prose page-head">
<p class="label">${esc(label)}</p>
<h1>${esc(h1)}</h1>
${html}
</div>${after}` }));
}

simple("/case-files/", {
  title: "The Case Files: Free PDFs Behind the Films · Vibe with Judeo",
  description: "Free Case Files from Vibe with Judeo: the timeline, maps, conflicting accounts and every source behind our biggest documentaries, sent to your inbox.",
  label: "The Case Files · free",
  h1: "The Case Files",
  html: `<p class="lede">A film has to move on. A case file doesn't. For our biggest stories we put the research into a free PDF you can keep: the full timeline, the maps, the places where the sources disagree, and every source we used.</p>
<h2>What's inside a case file</h2>
<ul>
<li>A dated timeline of what happened, with the uncertain parts marked as uncertain.</li>
<li>The maps and diagrams from the film, ready to read at your own pace.</li>
<li>Where the accounts conflict, side by side, so you can weigh them yourself.</li>
<li>The source list, with links, so you can follow any thread further.</li>
</ul>
<p>Our shelf already holds four free PDFs tied to flagship films on the channel: <a href="../films/amelia-earhart-nikumaroro-lagoon-evidence/">Amelia Earhart at Nikumaroro</a> and <a href="../films/amelia-earhart-taraia-object-expedition/">the Taraia Object expedition</a>, <a href="../films/edmund-fitzgerald-life-insurance/">the Edmund Fitzgerald</a>, <a href="../films/ss-richard-montgomery-explosives/">the SS Richard Montgomery</a>, and <a href="../films/titanic-wreck-2026/">the Titanic wreck</a>. More are added as new films come out.</p>
<h2>How it works</h2>
<p>Enter your email below. We send a short message asking you to confirm it; once you do, the case files are yours. Tick the box if you also want the weekly Case Files email when a new film is out. You can unsubscribe from any email in one click.</p>
${signup("../", { heading: "Send me the case files", id: "cf-signup" })}
<h2>Why we publish the research</h2>
<p>A documentary has to choose what to leave out. Timelines get compressed, maps flash past, and two sources that disagree cannot both be read aloud. The Case Files exist so none of that research is lost. Each PDF is written to be read on its own: what happened, in what order, what the evidence actually shows, and where honest people still disagree. Teachers, students and the simply curious use them to go deeper than a single viewing allows.</p>
<p>Case Files are free, and they stay free. They are supported by the films themselves, by advertising on this site, and by the <a href="../shop/">Judeo Archive</a> shop. If a file helps you, the best thank-you is to watch the film it belongs to, share it with someone who would argue about it, and check the sources for yourself. New files are added as new films are published, and the weekly email, if you opt in, tells you when one lands. Our <a href="../editorial-policy/">editorial policy</a> explains how every file is sourced and corrected.</p>
<p class="small">The signup is handled by Kit, our email provider. Read the <a href="../privacy/">site privacy notice</a> and the <a href="${site.caseFilesPrivacyUrl}" rel="noopener">Case Files privacy notice</a>.</p>`,
});

// Where Kit sends people after they confirm the site-wide Case Files signup (form 10081044). Not in the sitemap.
simple("/case-files/confirmed/", {
  title: "You're In: Download Your Free Case Files · Vibe with Judeo",
  description: "Thanks for confirming your email. Download the free Vibe with Judeo Case Files here: Amelia Earhart, the Edmund Fitzgerald, the SS Richard Montgomery and the Titanic.",
  label: "The Case Files · free",
  h1: "You're in. Here are your case files",
  noindex: true,
  html: `<p class="lede">Thanks for confirming your email. Every free case file we have published is below. Tap one to open the PDF, then save it to keep it.</p>
<ul>
<li><a href="../pdf/casefile-amelia-earhart.pdf">Amelia Earhart and the Taraia Object</a> (PDF, 11 pages). Goes with <a href="../../films/amelia-earhart-nikumaroro-lagoon-evidence/">the evidence for the lagoon</a> and <a href="../../films/amelia-earhart-taraia-object-expedition/">what the expedition found</a>.</li>
<li><a href="../pdf/casefile-edmund-fitzgerald.pdf">The Edmund Fitzgerald</a> (PDF, 12 pages). Goes with <a href="../../films/edmund-fitzgerald-life-insurance/">The Edmund Fitzgerald: Three Suspects and the Life Insurance Trail</a>.</li>
<li><a href="../pdf/casefile-ss-richard-montgomery.pdf">The SS Richard Montgomery</a> (PDF, 11 pages). Goes with <a href="../../films/ss-richard-montgomery-explosives/">SS Richard Montgomery: Why Britain Never Removed the Explosives</a>.</li>
<li><a href="../pdf/casefile-titanic-ru.pdf" hreflang="ru">The Titanic, in Russian</a> (PDF, 11 pages). Goes with <a href="../../films/titanic-wreck-2026/">What's Left of the Titanic Wreck in 2026</a>.</li>
</ul>
<p>New case files are added as new films come out. If you ticked the weekly box, we'll email you when one is ready; if not, check this shelf any time at <a href="../">vibewithjudeo.com/case-files</a>.</p>
<p class="small">Didn't mean to sign up? Every email from us has a one-click unsubscribe link. Read the <a href="${site.caseFilesPrivacyUrl}" rel="noopener">Case Files privacy notice</a>.</p>`,
});

simple("/shop/", {
  title: "Judeo Archive: Capsule 01 “Last Seen” · Vibe with Judeo",
  description: "Judeo Archive is the clothing and print label from Vibe with Judeo. Capsule 01, “Last Seen”, turns the case files into quiet, field-grade pieces.",
  label: "Judeo Archive · by Vibe with Judeo",
  h1: "Capsule 01: “Last Seen”",
  html: `<p class="lede">Judeo Archive is our own small label. The idea is simple: clothing and prints you'd actually wear and hang, made from the stories we cover, with nothing loud on them.</p>
<figure class="shop-figure"><picture><source type="image/webp" srcset="../img/brand/shop-chart-print.webp"><img src="../img/brand/shop-chart-print.jpg" width="800" height="993" alt="A chart print of the Central Pacific hanging above a wooden map cabinet" loading="lazy" decoding="async"></picture><figcaption>Chart Print, Plate I: the final leg toward Howland Island, July 1937.</figcaption></figure>
<p>The first capsule, “Last Seen”, starts with the Amelia Earhart case. The coordinates where her radio was last heard are embroidered on a tee; a chart of her final leg, drawn from public-domain survey data, is a print for the wall. Alongside them are knitwear, a field hoodie, a cap, a beanie, a desk mat and a tote, all in the same quiet archive colours.</p>
<p>Every piece helps fund the next film. Orders, sizing, shipping and returns are handled on the shop itself.</p>
<p>The archive idea runs through every piece. Coordinates are stitched rather than printed loud, charts are redrawn from public survey data rather than copied, and colours are taken from paper, canvas and sea charts. Nothing carries a slogan you have to explain. The aim is clothing and prints that start a conversation only if you want one, and that still make sense years after the film that inspired them.</p>
<p>Buying from the Judeo Archive directly funds research time, archive footage licences and the next expedition story. The shop is run on Fourthwall, which handles payment, printing, shipping and returns, so orders are covered by their buyer protections. Sizing, delivery times and return terms are listed on each product page in the shop. If anything arrives damaged or wrong, contact the shop first for a replacement or refund, and email us at <a href="mailto:${site.email}">${site.email}</a> if you get stuck.</p>
<p>New capsules follow new films. The <a href="../case-files/">Case Files</a> are the free companion to the shop: read the research, watch the <a href="../films/">films</a>, and wear the coordinates if the story stays with you.</p>
<h2>The capsule, piece by piece</h2>
<p><strong>Coordinates tee.</strong> The last heard position, embroidered small over the chest. Quiet enough for daily wear, exact enough for anyone who knows the case. <strong>Chart Print, Plate I.</strong> The final leg redrawn from public survey data, printed for the wall with the route, the island and the line that still gets argued about. <strong>Field hoodie and knitwear.</strong> Heavy, plain, archive colours, made for cold mornings and long reads. <strong>Cap and beanie.</strong> Small archive marks, no slogans. <strong>Desk mat and tote.</strong> The chart under your keyboard and the case files on your shoulder.</p>
<h2>How buying helps</h2>
<p>The Judeo Archive is the most direct way to fund Vibe with Judeo. Shop revenue pays for research time, archive footage licences, map work and the free <a href="../case-files/">Case Files</a> and <a href="../guides/">guides</a> on this site. It sits alongside YouTube revenue, site advertising and disclosed sponsorships, none of which choose topics or approve conclusions, as set out in our <a href="../editorial-policy/">editorial policy</a>. Future capsules follow future films, so the shelf grows with the archive. Join the <a href="../newsletter/">newsletter</a> to hear about a new capsule when its film lands, and browse the <a href="../films/">films</a> that inspired this one.</p>
<p><a class="btn" href="${site.shopUrl}" rel="noopener">Visit the shop</a></p>`,
});

simple("/about/", {
  title: "About Vibe with Judeo · Documentaries by Jude Akpan",
  description: "Vibe with Judeo makes narrated documentaries on real expeditions, disasters, mysteries and money, built on real footage, first-hand voices and listed sources.",
  label: "About",
  h1: "About Vibe with Judeo",
  html: `<p class="lede">Vibe with Judeo is a documentary channel on YouTube, run by ${esc(site.owner)} in ${esc(site.city)}, Canada.</p>
<p>We make narrated films about real events: people walking, rowing and paddling across continents, disasters and the science behind them, mysteries that people have argued over for decades, and the money stories behind the headlines. Recent films have followed Karl Bushby's walk home to Hull, the search for Amelia Earhart's plane at Nikumaroro, the 2026 El Niño and the unsold condos of Metro Vancouver.</p>
<h2>How we make the films</h2>
<ul>
<li><strong>Real footage first.</strong> Archive film, news clips, expedition video and photographs, credited on screen and in the description.</li>
<li><strong>The people involved, in their own words.</strong> Short interview and news clips, so you hear from the explorers, scientists and witnesses directly.</li>
<li><strong>Sources you can check.</strong> Every film lists its sources, and time-sensitive figures carry the date they were checked.</li>
<li><strong>Honest about what isn't known.</strong> Where accounts conflict, or a claim is disputed, we say so. Scenes that had to be recreated are labelled.</li>
</ul>
<h2>What this site is for</h2>
<p>The YouTube channel is where the films live. This website is the record around them: a permanent page for every documentary with its summary, chapters and sources, free <a href="../case-files/">Case Files</a> PDFs for the biggest stories, and topic shelves for <a href="../topics/expeditions/">expeditions</a>, <a href="../topics/disasters/">disasters</a>, <a href="../topics/mysteries/">mysteries</a> and <a href="../topics/money/">money</a> so a single film can lead you to the next one. It exists so the work can be found, checked and cited long after a video leaves the recommendation feed.</p>
<p>Vibe with Judeo is independent. Revenue comes from YouTube, advertising on this site, sponsorships that are disclosed in the film, and the <a href="../shop/">Judeo Archive</a> shop. No sponsor chooses a topic, sees a script before publication, or approves a conclusion. How sources are picked, how uncertainty is labelled, and how corrections work are all set out in the <a href="../editorial-policy/">editorial policy</a>, and the person responsible for every film is named on the <a href="../author/jude-akpan/">author page</a>.</p>
<h2>Get in touch</h2>
<p>Spotted a mistake, have a story we should look at, or want to work together? Email <a href="mailto:${site.email}">${site.email}</a>. More on the <a href="../contact/">contact page</a>.</p>`,
  after: `<div class="wrap">${subscribeBand()}</div>`,
});

simple("/contact/", {
  title: "Contact · Vibe with Judeo",
  description: "Contact Vibe with Judeo: story tips, corrections, press and brand partnerships. Email hello@vibewithjudeo.com.",
  label: "Contact",
  h1: "Contact",
  html: `<p class="lede">The best way to reach us is email: <a href="mailto:${site.email}">${site.email}</a>.</p>
<h2>Brand deals and sponsorships</h2>
<p>Brand partnerships are welcome. If your product suits an audience that watches long documentaries about expeditions, science, history and money, send a short note with what you have in mind, your timeline and a budget range.</p>
<h2>Corrections</h2>
<p>If you think a film or a page here gets something wrong, tell us which film, the timestamp and your source. We read every one.</p>
<h2>Story tips and press</h2>
<p>Tips about stories we should cover, and press or licensing questions, go to the same address.</p>
<h2>Before you write</h2>
<p>For a correction, the fastest route is the film title, the timestamp, the claim you believe is wrong, and a source we can check. Corrections that hold up are fixed on the film page, noted in the video description, and acknowledged in our <a href="../editorial-policy/">editorial policy</a> process. For a story tip, tell us what happened, why it matters now, and where the primary record lives: court filings, expedition logs, investigation reports and first-hand accounts are gold. We cannot reply to every tip, but every one is read.</p>
<p>For sponsorship, include your product, your timeline and a budget range, and we will reply with audience details and rates if there is a fit. Sponsorships are always disclosed, and sponsors never approve scripts or conclusions. For shop orders, sizing, shipping and returns are handled inside the <a href="../shop/">Judeo Archive</a> shop on Fourthwall, which is the fastest place to resolve an order. For privacy questions about this site or the Case Files list, see the <a href="../privacy/">privacy notice</a> first, then email us if anything is unclear.</p>
<p>If you are writing about a film, naming it in the subject line helps it reach the right thread quickly. Attachments are welcome for documents and photographs you own the rights to share. Please do not send confidential material you are not authorised to share.</p>
<p>We are based in Vancouver, Canada, and usually reply within a few working days. The channel itself is on <a href="${site.youtubeChannel}" rel="noopener">YouTube</a>, where new films appear first.</p>`,
});

simple("/privacy/", {
  title: "Privacy Notice · Vibe with Judeo",
  description: "How vibewithjudeo.com handles your data: Case Files signup via Kit, Google AdSense advertising cookies, analytics, YouTube embeds, EEA consent, retention and your rights.",
  label: "Privacy",
  h1: "Privacy notice",
  html: `<p class="lede">This notice covers vibewithjudeo.com, operated by ${esc(site.owner)} in ${esc(site.city)}, Canada. It explains what data the site collects, why, who processes it, and the choices you have.</p>
<h2>Advertising and cookies</h2>
<p>This site shows advertising served by Google AdSense. Google and its partners use cookies and similar technologies, including web beacons and IP addresses, to serve ads based on your visits to this and other websites, to measure ad performance, and to prevent fraud. You can learn how Google uses data from sites that use its services at <a href="https://policies.google.com/technologies/partner-sites" rel="noopener">policies.google.com/technologies/partner-sites</a>, and you can opt out of personalised advertising at <a href="https://adssettings.google.com" rel="noopener">Google Ads Settings</a> or <a href="https://www.aboutads.info/choices" rel="noopener">aboutads.info/choices</a>. Blocking cookies in your browser may limit ad personalisation but will not block the films or articles.</p>
<h2>Consent in the EEA, UK and Switzerland</h2>
<p>Where required by law, advertising and analytics cookies are used only with your consent, collected through a consent message shown to visitors in the European Economic Area, the United Kingdom and Switzerland. You can withdraw or change consent at any time through that message or your browser settings. Withdrawing consent does not affect the lawfulness of processing before withdrawal.</p>
<h2>Analytics</h2>
<p>We may use Google Analytics 4 to understand which films and pages people read, in aggregate. Analytics uses cookies and collects usage data such as pages visited, approximate location and device type. We do not use analytics to identify individual readers, and we do not sell personal data. You can opt out with the <a href="https://tools.google.com/dlpage/gaoptout" rel="noopener">Google Analytics opt-out add-on</a>.</p>
<h2>The Case Files signup</h2>
<p>If you use the signup form, we receive the email address you enter and, if you add it, your first name. We use them to send the free case files and, only if you tick the box, the weekly Case Files email. Nothing is sent until you confirm your address (double opt-in), and every email has a one-click unsubscribe link. The form is processed by <a href="https://kit.com" rel="noopener">Kit</a>, our email provider, which stores your details on our behalf. The full Case Files notice is at <a href="${site.caseFilesPrivacyUrl}" rel="noopener">${site.caseFilesPrivacyUrl.replace("https://", "")}</a>. We keep signup data while you remain subscribed, then delete or anonymise it within a reasonable period after unsubscribe, keeping only records needed to prove consent and honour suppression.</p>
<h2>YouTube videos</h2>
<p>Film pages show a still image, not a live player. Nothing loads from YouTube until you press play. The video then loads from youtube-nocookie.com and YouTube's privacy policy applies to that player, including any cookies YouTube sets after playback begins.</p>
<h2>Hosting, shop and other processors</h2>
<p>The site is hosted on GitHub Pages, which may log technical data such as IP addresses for security. The Judeo Archive shop at shop.vibewithjudeo.com runs on Fourthwall under its own privacy policy. Fonts and images on this site are self-hosted. Processors we use are Google (AdSense, Analytics, YouTube), Kit (email), GitHub (hosting) and Fourthwall (shop). Each processes data under its own terms and safeguards for international transfers.</p>
<h2>Children</h2>
<p>This site is made for a general adult audience and is not directed at children under 13, or the minimum age in your country. We do not knowingly collect personal data from children. If you believe a child has provided data, contact us and we will delete it.</p>
<h2>Your rights and contact</h2>
<p>Depending on where you live, you may have rights to access, correct, delete or export your personal data, to object to or restrict processing, and to complain to a privacy regulator. To exercise any right, email <a href="mailto:${site.email}">${site.email}</a>. We respond within a reasonable time and may need to verify your identity first. This notice may be updated as the site changes; the date below shows the latest version.</p>
<p class="small">Last updated ${longDate(BUILD_DATE.replace(/-/g, ""))}. See also our <a href="../terms/">terms of use</a> and <a href="../editorial-policy/">editorial policy</a>.</p>`,
});


// Terms, author, editorial policy
simple("/terms/", {
  title: "Terms of Use · Vibe with Judeo",
  description: "Terms for using vibewithjudeo.com: content ownership, fair use, advertising disclosure, external links, accuracy, liability and contact.",
  label: "Terms",
  h1: "Terms of use",
  html: `<p class="lede">By using vibewithjudeo.com you agree to these terms. The site is operated by ${esc(site.owner)} in ${esc(site.city)}, Canada, as the companion to the Vibe with Judeo YouTube channel.</p>
<h2>Content and ownership</h2>
<p>Films, writing, case files, images and design on this site belong to Vibe with Judeo or are used under licence or fair dealing, with credits on the relevant page. You may watch, read, link to and share pages for personal and educational use, and quote short excerpts with attribution and a link. You may not republish films or case files wholesale, sell them, or present them as your own work. Archive footage and photographs remain the property of their owners.</p>
<h2>Accuracy and editorial standards</h2>
<p>We work to the standards in our <a href="../editorial-policy/">editorial policy</a>: primary sources first, uncertainty labelled, corrections published. Documentary research still involves judgement, and new evidence can change a story. Nothing here is professional advice, and time-sensitive figures are dated where they appear. If you spot an error, contact us through the <a href="../contact/">contact page</a> with a source and we will review it.</p>
<h2>Advertising and sponsorship</h2>
<p>This site carries advertising, including Google AdSense, and films may include disclosed sponsorships. Advertisers and sponsors do not choose topics, approve scripts or influence conclusions. Ads are served by third parties; we do not endorse every product advertised, and your dealings with advertisers are between you and them. Our <a href="../privacy/">privacy notice</a> explains advertising cookies and your choices.</p>
<h2>External links and shop</h2>
<p>Pages link to YouTube, source documents, Kit and the Judeo Archive shop on Fourthwall. Those services have their own terms and privacy policies, and we are not responsible for their content or availability. Shop purchases are contracts with the shop operator under the terms shown at checkout, including shipping and returns.</p>
<h2>Acceptable use and liability</h2>
<p>Do not misuse the site: no scraping that burdens the service, no attempts to break security, no impersonation, and no unlawful use. The site is provided as is, without warranties, and to the extent permitted by law we are not liable for losses arising from use of the site or reliance on its content. Nothing in these terms limits liability that cannot be limited by law. These terms may be updated; continued use after an update means you accept the new version. Questions: <a href="mailto:${site.email}">${site.email}</a>.</p>`,
});

simple("/author/jude-akpan/", {
  title: "Jude Akpan, Creator of Vibe with Judeo · Author",
  description: "Jude Akpan is the creator, writer and narrator of Vibe with Judeo documentaries on expeditions, disasters, mysteries and money, made in Vancouver, Canada.",
  label: "Author",
  h1: "Jude Akpan",
  html: `<p class="lede">Jude Akpan is the creator, researcher, writer and narrator of Vibe with Judeo, a documentary channel made in ${esc(site.city)}, Canada.</p>
<p>Jude builds each film from the record outwards: expedition logs, investigation reports, court and archive documents, contemporary news footage and the words of the people who were there. The channel covers four shelves, <a href="../../topics/expeditions/">expeditions</a>, <a href="../../topics/disasters/">disasters</a>, <a href="../../topics/mysteries/">mysteries</a> and <a href="../../topics/money/">money</a>, united by one rule: show the evidence, label the uncertainty, and list every source so viewers can check the work. Recent films include the search for Amelia Earhart at Nikumaroro, Karl Bushby's walk home, Everest's Green Boots, the Congo Basin and Metro Vancouver's unsold condos. The full archive is on the <a href="../../films/">films page</a>.</p>
<p>Alongside the films, Jude publishes free <a href="../../case-files/">Case Files</a> PDFs that collect the timeline, maps and conflicting accounts behind the biggest stories, and runs the <a href="../../shop/">Judeo Archive</a> label, whose capsule pieces are drawn from the same research. How sources are chosen, how recreations are labelled, and how corrections are handled are set out in the <a href="../../editorial-policy/">editorial policy</a>. Sponsors and advertisers do not approve scripts or conclusions.</p>
<p>The approach is deliberately old-fashioned. A film begins with a question and a pile of records, not a conclusion looking for support. Routes are retraced on maps, timelines are rebuilt from dated documents, and claims that appear in every retelling are traced back to whoever said them first. That discipline is why each film page on this site carries its sources in the open, and why the Case Files exist at all: the audience should be able to disagree with the narration using the same evidence the narration used.</p>
<p>For story tips, corrections, press and partnerships, email <a href="mailto:${site.email}">${site.email}</a> or use the <a href="../../contact/">contact page</a>. Corrections, tips and partnership notes are all read personally, and verified corrections are published rather than buried. New films appear first on <a href="${site.youtubeChannel}" rel="noopener">YouTube</a>.</p>`,
});

simple("/editorial-policy/", {
  title: "Editorial Policy and Corrections · Vibe with Judeo",
  description: "How Vibe with Judeo researches documentaries: primary sources, labelling uncertainty and recreations, sponsorship independence, AI disclosure and corrections.",
  label: "Editorial policy",
  h1: "Editorial policy",
  html: `<p class="lede">Vibe with Judeo makes documentaries about real events. This policy explains how we research them, what we label, and what happens when we get something wrong. The person responsible for every film is <a href="../author/jude-akpan/">Jude Akpan</a>.</p>
<h2>Sources first</h2>
<p>Research starts with primary material where it exists: expedition logs, official investigations, court records, archive documents, data sets and first-hand accounts. Secondary reporting is used to find primary material, not to replace it. Every film page lists its sources, time-sensitive figures carry the date they were checked, and the free <a href="../case-files/">Case Files</a> show where sources disagree rather than smoothing the disagreement away.</p>
<h2>Uncertainty, recreations and visuals</h2>
<p>Where accounts conflict or a claim is disputed, the film says so. Scenes that had to be recreated, maps drawn for clarity, and any illustrative or AI-assisted visuals are labelled as such and are never presented as archive footage. Archive film, photographs and interview clips are credited on screen or in the description. We do not invent dialogue, composite real people, or present speculation as established fact.</p>
<h2>Independence and disclosure</h2>
<p>Revenue comes from YouTube, advertising on this site, disclosed sponsorships and the <a href="../shop/">Judeo Archive</a> shop. Sponsors and advertisers do not choose topics, see scripts before publication, or approve conclusions. Sponsorship inside a film is disclosed in the film. If a product or trip is ever provided free for coverage, that is disclosed too.</p>
<h2>Corrections</h2>
<p>If we get something wrong, we fix it. Send the film, timestamp, claim and a checkable source through the <a href="../contact/">contact page</a>. Verified corrections are made on the film page, noted in the video description, and, where the error is material, acknowledged in a follow-up. We would rather correct the record than defend a mistake. Readers can browse the <a href="../films/">film archive</a> and <a href="../topics/">topic shelves</a> knowing each page can be challenged the same way.</p>`,
});

// Topic hubs
{
  const HUBS = [
    ["expeditions", "expedition", "Expeditions", "Journeys measured in years and continents: walks, rows and climbs, told from logs, footage and the people who made them."],
    ["disasters", "disaster", "Disasters", "Wrecks, floods and extreme weather, told through investigations and evidence rather than spectacle."],
    ["mysteries", "mystery", "Mysteries", "Famous unanswered questions with evidence and legend kept apart, from Nikumaroro to the high Himalaya."],
    ["money", "money", "Money", "Housing, markets and the numbers behind the headlines, checked against the data."],
  ];
  const hubBody = (name, blurb, list, topicGuides, r) => `<section class="wrap page-head"><p class="label">Topic shelf</p><h1>${name}</h1><p class="lede">${blurb}</p></section>
<section class="wrap prose"><p>This shelf collects the Vibe with Judeo documentaries filed under ${name.toLowerCase()}, newest first. Every film page carries a written summary, chapter markers and a full source list, because these are stories where a single repeated detail can bend the whole record. Watch the film, then open the sources and check the claim that surprised you. Where a free <a href="${r}case-files/">Case File</a> exists, it collects the timeline, maps and conflicting accounts in one PDF.</p>
<p>Read this shelf in any order. Newer films often revisit questions older ones raised, and the source lists show how the evidence has moved. If a story on this shelf is one of the biggest on the channel, its Case File goes further than the film can: full timeline, maps, and the points where accounts conflict, side by side. That is the heart of Vibe with Judeo. The film tells the story, and the record stays open beside it for anyone who wants to test it.</p>
<p>Our <a href="${r}editorial-policy/">editorial policy</a> explains how sources are chosen, how uncertainty and recreations are labelled, and how corrections are published. Films are researched and narrated by <a href="${r}author/jude-akpan/">Jude Akpan</a> in Vancouver, Canada. When you finish this shelf, the other shelves are <a href="${r}topics/expeditions/">Expeditions</a>, <a href="${r}topics/disasters/">Disasters</a>, <a href="${r}topics/mysteries/">Mysteries</a> and <a href="${r}topics/money/">Money</a>, or browse the complete <a href="${r}films/">film archive</a>.</p></section>
<section class="wrap"><div class="grid">${list.map((f) => card(r, f, "h2")).join("\n")}</div></section>
${topicGuides.length ? `<section class="wrap related"><h2>Long-form ${name.toLowerCase()} guides</h2><div class="grid">${topicGuides.map((g) => `<a class="card" href="${r}guides/${g.slug}/"><span class="label">Guide · ${guideWords(g).toLocaleString()} words</span><h3 class="card-title">${esc(g.h1)}</h3><p>${esc(g.dek)}</p></a>`).join("\n")}</div></section>` : ""}
<div class="wrap">${signup(r, { id: "hub-signup" })}</div>`;
  add("/topics/", layout({
    urlPath: "/topics/", title: "Documentary Topics: Expeditions, Disasters & Mysteries",
    description: "Browse Vibe with Judeo documentaries by topic shelf: expeditions, disasters, mysteries and money, each film with summary, chapters and sources.",
    body: `<section class="wrap page-head"><p class="label">Topics</p><h1>Browse by topic</h1><p class="lede">Four shelves, one rule: show the evidence and list the sources.</p></section>
<section class="wrap prose"><p>Vibe with Judeo documentaries are organised into four topic shelves. <a href="expeditions/">Expeditions</a> follows people who walk, row and climb across continents and oceans. <a href="disasters/">Disasters</a> examines wrecks, floods and extreme weather through the investigations that followed. <a href="mysteries/">Mysteries</a> separates evidence from legend in famous unanswered questions. <a href="money/">Money</a> follows housing and markets through the numbers themselves. Each shelf page gathers its films newest first, and every film page includes a written summary, chapters and sources you can check.</p>
<p>Some films sit on more than one shelf, because real stories refuse tidy categories. An Everest film is an expedition and a mystery. A Titanic film is a disaster and a piece of ocean history. Cross-filed films appear on each shelf they belong to, and every film page links back to its shelves, so you can follow a theme across the archive without losing your place. Shelves grow as new films are published, and older films stay in place with their sources intact.</p>
<p>New here. Start with the shelf that matches your curiosity, follow the source links on any film that grabs you, then take the free <a href="../case-files/">Case Files</a> for the deepest stories. How films are researched is set out in our <a href="../editorial-policy/">editorial policy</a>, and the complete archive, newest first with every source list attached, lives on the <a href="../films/">films page</a>.</p></section>
<section class="wrap"><div class="grid">${HUBS.map(([slug, , name, blurb]) => `<a class="card" href="${slug}/"><span class="label">Topic shelf</span><h2 class="card-title">${name}</h2><p>${blurb}</p></a>`).join("\n")}</div></section>`,
    jsonld: [{ "@context": "https://schema.org", "@type": "CollectionPage", name: "Documentary Topics", url: abs("/topics/"), isPartOf: { "@id": abs("/#website") } },
      { "@context": "https://schema.org", "@type": "BreadcrumbList", itemListElement: [{ "@type": "ListItem", position: 1, name: "Home", item: abs("/") }, { "@type": "ListItem", position: 2, name: "Topics", item: abs("/topics/") }] }],
  }));
  for (const [slug, topic, name, blurb] of HUBS) {
    const list = publishedFilms.filter((f) => f.topics.includes(topic));
    const topicGuides = guides.filter((g) => (g.topics || []).includes(topic));
    add(`/topics/${slug}/`, layout({
      urlPath: `/topics/${slug}/`, title: `${name} Documentaries`,
      description: `Watch ${list.length} Vibe with Judeo ${name.toLowerCase()} documentaries and long-form guides with full timelines, chapters and listed primary sources.`,
      body: hubBody(name, blurb, list, topicGuides, "../../"),
      jsonld: [{ "@context": "https://schema.org", "@type": "CollectionPage", name: `${name} Documentaries`, url: abs(`/topics/${slug}/`), isPartOf: { "@id": abs("/#website") }, author: { "@type": "Person", name: site.owner, url: abs("/author/jude-akpan/") } },
        { "@context": "https://schema.org", "@type": "ItemList", itemListElement: list.map((f, i) => ({ "@type": "ListItem", position: i + 1, url: abs(`/films/${f.slug}/`), name: f.h1 })) },
        { "@context": "https://schema.org", "@type": "BreadcrumbList", itemListElement: [{ "@type": "ListItem", position: 1, name: "Home", item: abs("/") }, { "@type": "ListItem", position: 2, name: "Topics", item: abs("/topics/") }, { "@type": "ListItem", position: 3, name, item: abs(`/topics/${slug}/`) }] }],
    }));
  }
}


// Guides / articles
{
  const r = "../";
  add("/guides/", layout({
    urlPath: "/guides/", title: "Documentary Guides and Articles · Vibe with Judeo",
    description: "Long-form guides behind the Vibe with Judeo documentaries: evidence, timelines, maps and sources for expeditions, disasters, mysteries and money stories.",
    body: `<section class="wrap page-head"><p class="label">Guides</p><h1>Guides behind the films</h1><p class="lede">Long-form articles that go deeper than a single film: the evidence, the timeline, where sources disagree, and what to read next.</p></section>
<section class="wrap prose"><p>Every Vibe with Judeo film starts as research, and some stories deserve more room than narration allows. These guides collect that research in readable form. Each one is linked to the films it supports, lists its sources, and follows the same <a href="../editorial-policy/">editorial policy</a> as the channel: primary records first, uncertainty labelled, corrections published. Read a guide before a film for context, or after it to test what you just watched against the record.</p>
<p>Guides are organised around the channel shelves: <a href="../topics/expeditions/">expeditions</a>, <a href="../topics/disasters/">disasters</a>, <a href="../topics/mysteries/">mysteries</a> and <a href="../topics/money/">money</a>. For the deepest stories, the free <a href="../case-files/">Case Files</a> PDFs add maps and full timelines, and the <a href="../newsletter/">weekly newsletter</a> tells you when a new film and guide land.</p></section>
<section class="wrap"><div class="grid">${guides.map((g) => `<a class="card" href="${g.slug}/"><span class="label">Guide · ${guideWords(g).toLocaleString()} words</span><h2 class="card-title">${esc(g.h1)}</h2><p>${esc(g.dek)}</p></a>`).join("\n")}</div></section>
<div class="wrap">${signup(r, { id: "guides-signup" })}</div>`,
    jsonld: [{ "@context": "https://schema.org", "@type": "CollectionPage", name: "Documentary Guides", url: abs("/guides/"), isPartOf: { "@id": abs("/#website") } },
      { "@context": "https://schema.org", "@type": "ItemList", itemListElement: guides.map((g, i) => ({ "@type": "ListItem", position: i + 1, url: abs(`/guides/${g.slug}/`), name: g.h1 })) },
      { "@context": "https://schema.org", "@type": "BreadcrumbList", itemListElement: [{ "@type": "ListItem", position: 1, name: "Home", item: abs("/") }, { "@type": "ListItem", position: 2, name: "Guides", item: abs("/guides/") }] }],
  }));
  for (const g of guides) {
    const rr = "../../"; const urlPath = `/guides/${g.slug}/`;
    const linked = (g.films || []).map((slug) => bySlug[slug]).filter(Boolean);
    const sections = g.sections.map((sec) => `<h2>${esc(sec.heading)}</h2>\n${(sec.paragraphs || []).map((x) => `<p>${esc(x)}</p>`).join("\n")}${sec.bullets ? `<ul>${sec.bullets.map((b) => `<li>${esc(b)}</li>`).join("")}</ul>` : ""}`).join("\n");
    const body = `<article><div class="wrap narrow"><nav class="crumbs" aria-label="Breadcrumb"><a href="${rr}">Home</a> <span aria-hidden="true">/</span> <a href="${rr}guides/">Guides</a></nav>
<p class="label">Guide · ${guideWords(g).toLocaleString()} words</p><h1>${esc(g.h1)}</h1><p class="dek">${esc(g.dek)}</p>
<p class="small">By <a href="${rr}author/jude-akpan/">Jude Akpan</a> · <a href="${rr}editorial-policy/">How we source our work</a> · <a href="${rr}newsletter/">Weekly newsletter</a></p>
<div class="writeup">${sections}</div>
<section class="sources"><h2>Sources and further reading</h2><ul>${(g.sources || []).map((x) => x.url ? `<li><a href="${esc(x.url)}" rel="noopener">${esc(x.label)}</a></li>` : `<li>${esc(x.label)}</li>`).join("")}</ul></section>
${signup(rr, { id: "guide-signup" })}${shopBlock(rr)}</div>
${linked.length ? `<section class="wrap related"><h2>Watch the films</h2><div class="grid">${linked.map((f) => card(rr, f, "h3")).join("\n")}</div></section>` : ""}
<section class="wrap related"><h2>More guides</h2><div class="grid">${guides.filter((o) => o !== g).slice(0, 3).map((o) => `<a class="card" href="../${o.slug}/"><span class="label">Guide</span><h3 class="card-title">${esc(o.h1)}</h3><p>${esc(o.dek)}</p></a>`).join("\n")}</div></section></article>`;
    const guideOg = linked[0] ? abs(`/img/films/${linked[0].slug}-1280.jpg`) : abs("/img/brand/og-default.jpg");
    add(urlPath, layout({ urlPath, title: g.seo_title, description: g.meta_description, body, ogType: "article", ogImage: guideOg,
      jsonld: [{ "@context": "https://schema.org", "@type": "Article", headline: g.h1, description: fitDesc(g.meta_description), image: guideOg, datePublished: g.date, dateModified: g.date, author: { "@type": "Person", name: site.owner, url: abs("/author/jude-akpan/") }, publisher: { "@type": "Organization", name: site.name, url: abs("/"), logo: { "@type": "ImageObject", url: abs("/img/brand/icon-512.png") } }, mainEntityOfPage: abs(urlPath), inLanguage: "en" },
        { "@context": "https://schema.org", "@type": "BreadcrumbList", itemListElement: [{ "@type": "ListItem", position: 1, name: "Home", item: abs("/") }, { "@type": "ListItem", position: 2, name: "Guides", item: abs("/guides/") }, { "@type": "ListItem", position: 3, name: g.h1, item: abs(urlPath) }] }] }));
  }
}

// Newsletter landing
simple("/newsletter/", {
  title: "Weekly Newsletter and Free Case Files · Vibe with Judeo",
  description: "Join the Vibe with Judeo weekly newsletter: new documentary alerts, free Case Files PDFs, guides and source notes. Free, double opt-in, unsubscribe any time.",
  label: "Newsletter · free",
  h1: "The weekly Case Files email",
  html: `<p class="lede">One short email a week when a new film is out, plus the free Case Files PDFs behind our biggest documentaries.</p>
<h2>What you get</h2>
<ul>
<li><strong>New film alerts</strong> with the story, the runtime and the guide that goes with it.</li>
<li><strong>Free Case Files</strong>: timelines, maps, conflicting accounts and every source, as PDFs you keep.</li>
<li><strong>Source notes</strong> when new evidence moves a story we have already covered.</li>
<li><strong>Corrections</strong> in the open, the same standard as our <a href="../editorial-policy/">editorial policy</a>.</li>
</ul>
<p>The newsletter is the owned channel behind the channel. YouTube decides what the feed shows; email reaches you directly. It is written by <a href="../author/jude-akpan/">Jude Akpan</a>, sent through Kit, and never sold or shared. Sign up below, confirm your address in the message we send, and the case files are yours. Tick the weekly box for the weekly note; leave it unticked for case files only. Every email carries a one-click unsubscribe link, and the <a href="../privacy/">privacy notice</a> explains exactly what is stored and why.</p>
${signup("../", { heading: "Join the newsletter", id: "nl-signup" })}
<h2>Start reading now</h2>
<p>While the first email is on its way, browse the <a href="../guides/">guides</a>, the <a href="../films/">film archive</a> and the four topic shelves: <a href="../topics/expeditions/">expeditions</a>, <a href="../topics/disasters/">disasters</a>, <a href="../topics/mysteries/">mysteries</a> and <a href="../topics/money/">money</a>. The <a href="../case-files/">Case Files shelf</a> lists every free PDF, and the <a href="../shop/">Judeo Archive</a> turns the same research into clothing and prints that fund the next film.</p>`,
});

// End-screen code words (vwj-doc-standard §17): vibewithjudeo.com/<code>/ forwards to the film's free Kit case-file page.
// noindex (so not in the sitemap); the same file is always linked on the video's description line 1, so nothing is gated behind watching.
{
  const codesFile = path.join(ROOT, "content/codes.json");
  const codes = fs.existsSync(codesFile) ? JSON.parse(fs.readFileSync(codesFile, "utf8")).codes || [] : [];
  const taken = new Set(pages.map((p) => p.urlPath.split("/")[1]));
  for (const c of codes) {
    if (!/^[a-z]{3,20}$/.test(c.code)) throw new Error(`codes.json: bad code "${c.code}" (3-20 lowercase letters)`);
    if (!/^[a-z0-9-]+$/.test(c.slug)) throw new Error(`codes.json: bad Kit slug "${c.slug}"`);
    if (taken.has(c.code)) throw new Error(`codes.json: code "${c.code}" clashes with an existing site path`);
    taken.add(c.code);
    const kit = `https://vibewithjudeo.kit.com/${c.slug}?utm_source=youtube&utm_medium=endscreen&utm_campaign=${encodeURIComponent(c.utm_campaign || c.code)}`;
    simple(`/${c.code}/`, {
      title: `${c.title}: Free Case File · Vibe with Judeo`,
      description: `You typed the code from the end of the film. This page opens the free ${c.title} case file from Vibe with Judeo: timeline, maps and every source.`,
      label: "The Case Files · free",
      h1: `Your free case file: ${c.title}`,
      noindex: true,
      refresh: kit,
      html: `<p class="lede">Taking you to the free case file now. If nothing happens, <a href="${esc(kit)}" rel="noopener">open the ${esc(c.title)} case file</a>.</p>
<p>The case file is free. Enter your email on the next page and confirm it, and the PDF is yours. Every email has a one-click unsubscribe link. Read the <a href="../privacy/">site privacy notice</a>.</p>
<p class="small">More free files are on the shelf: <a href="../case-files/">vibewithjudeo.com/case-files</a>.</p>`,
    });
  }
}

// 404 (served by Pages at any depth: links are relative to <base>)
pages.push({
  urlPath: "/404.html",
  html: layout({
    urlPath: "/404.html", is404: true,
    title: "Page not found · Vibe with Judeo",
    description: "This page doesn't exist. Browse all Vibe with Judeo documentaries.",
    body: `<div class="wrap narrow page-head prose"><p class="label">404</p><h1>This page isn't here</h1>
<p class="lede">The link may be old, or the page may have moved. The films are all still here.</p>
<p><a class="btn" href="films/">Browse all films</a> <a class="btn btn-ghost" href="./">Go to the home page</a></p></div>
<section class="wrap"><div class="grid">${publishedFilms.slice(0, 3).map((f) => card("", f)).join("\n")}</div></section>`,
  }),
});

// ---------- write ----------
fs.rmSync(DIST, { recursive: true, force: true });
fs.mkdirSync(DIST, { recursive: true });
fs.cpSync(path.join(ROOT, "static"), DIST, { recursive: true });
for (const p of pages) {
  const out = p.urlPath.endsWith(".html") ? path.join(DIST, p.urlPath) : path.join(DIST, p.urlPath, "index.html");
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, p.html);
}
fs.writeFileSync(path.join(DIST, "CNAME"), new URL(SITE_URL).host + "\n");
fs.writeFileSync(path.join(DIST, ".nojekyll"), "");
fs.writeFileSync(path.join(DIST, "robots.txt"), `User-agent: *\nAllow: /\n\nSitemap: ${abs("/sitemap.xml")}\n`);

const sm = pages.filter((p) => !p.urlPath.endsWith(".html") && !p.html.includes('<meta name="robots" content="noindex">')).map((p) => {
  const f = films.find((x) => `/films/${x.slug}/` === p.urlPath);
  const lastmod = f?.yt ? isoDate(f.yt.upload_date) : BUILD_DATE;
  const video = f ? `
    <video:video>
      <video:thumbnail_loc>${abs(`/img/films/${f.slug}-1280.jpg`)}</video:thumbnail_loc>
      <video:title>${esc(f.yt.title)}</video:title>
      <video:description>${esc(f.meta_description)}</video:description>
      <video:player_loc>https://www.youtube.com/embed/${f.id}</video:player_loc>
      <video:duration>${Math.round(f.yt.duration)}</video:duration>
      <video:publication_date>${uploadIso(f)}</video:publication_date>
    </video:video>` : "";
  return `  <url>\n    <loc>${abs(p.urlPath)}</loc>\n    <lastmod>${lastmod}</lastmod>${video}\n  </url>`;
});
fs.writeFileSync(path.join(DIST, "sitemap.xml"), `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:video="http://www.google.com/schemas/sitemap-video/1.1">
${sm.join("\n")}
</urlset>
`);

console.log(`Built ${pages.length} pages (${films.length} films) -> dist/  [SITE_URL=${SITE_URL}]`);
for (const f of films) console.log(`  ${(f.id||"unpublished").padEnd(12)} ${String(words(f)).padStart(4)} words  /films/${f.slug}/`);
