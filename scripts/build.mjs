#!/usr/bin/env node
/**
 * Build the site into dist/.
 *
 * Reads data/*.json, derives Simplified Chinese, renders every page in three
 * languages, copies the legacy site verbatim, and verifies the result.
 * Zero dependencies beyond node: builtins.
 */

import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";

import {
  BASE,
  BuildError,
  LANGS,
  canonical,
  esc,
  fileFor,
  loc,
  marker,
  page,
  statusBadge,
  t,
  tagChips,
  urlFor,
} from "./lib/render.mjs";
import { BLOG_TYPES, DIST, ROOT, loadData } from "./lib/load-data.mjs";
import { checkLinks, checkNoindex } from "./lib/verify.mjs";

const { profile, resume, projects, hire, demos, posts, signup, strings, reviewed, todos } =
  loadData();

// -------------------------------------------------------------- small helpers

const isTodo = (v) => v === "TODO(owner)";
const byProjectRank = (a, b) => (a.rank ?? 99) - (b.rank ?? 99);
const featuredProjects = projects.filter((p) => p.group === "flagship").sort(byProjectRank);
const experienceUrl = (lang, url) => url.startsWith("/") ? urlFor(lang, url.slice(1)) : url;
const paragraphs = (list, lang) =>
  list.map((p) => `<p>${esc(loc(p, lang))}</p>`).join("\n        ");

const CHANNEL_COPY_SCRIPT = `<script>(function(){
var btns=[].slice.call(document.querySelectorAll("[data-copy-text]"));
for(var i=0;i<btns.length;i++){btns[i].addEventListener("click",function(){
  var b=this;
  var text=b.getAttribute("data-copy-text")||"";
  var hint=b.querySelector(".copy-hint");
  var original=hint?hint.textContent:"";
  var done=function(){
    if(!hint)return;
    hint.textContent=b.getAttribute("data-copied-label")||original;
    setTimeout(function(){hint.textContent=original},1600);
  };
  if(navigator.clipboard&&navigator.clipboard.writeText){
    navigator.clipboard.writeText(text).then(done,function(){});
  }else{
    var t=document.createElement("textarea");
    t.value=text;t.setAttribute("readonly","");t.style.position="fixed";t.style.opacity="0";
    document.body.appendChild(t);t.select();
    try{document.execCommand("copy");done();}catch(e){}
    document.body.removeChild(t);
  }
});}
})();</script>`;

// Sitemap freshness. A shallow CI checkout cannot see a file's last change, so
// `git log` may only return the branch tip; falling back to the build date is
// honest (it is when the sitemap was produced), never a hand-written content
// date.
const BUILD_DATE = new Date().toISOString().slice(0, 10);
const lastmodCache = new Map();
function lastmodFor(...rels) {
  for (const rel of rels) {
    if (lastmodCache.has(rel)) {
      const cached = lastmodCache.get(rel);
      if (cached) return cached;
      continue;
    }
    let date = "";
    try {
      date = execFileSync("git", ["log", "-1", "--format=%cs", "--", rel], {
        cwd: ROOT,
        encoding: "utf8",
        stdio: ["ignore", "pipe", "ignore"],
      }).trim();
    } catch {
      date = "";
    }
    lastmodCache.set(rel, date);
    if (date) return date;
  }
  return BUILD_DATE;
}

function metaFor(lang, pathKey, extra = {}) {
  return {
    title: t(strings, `meta.title.${pathKey}`, lang, extra),
    description: t(strings, `meta.desc.${pathKey}`, lang, extra),
  };
}

function personJsonLd(lang) {
  return {
    "@context": "https://schema.org",
    "@type": "ProfilePage",
    url: canonical(lang),
    inLanguage: lang,
    mainEntity: {
      "@type": "Person",
      name: loc(profile.name, lang),
      jobTitle: loc(profile.headline, lang),
      description: loc(profile.tagline, lang),
      image: BASE + profile.photo,
      url: canonical(lang),
      address: {
        "@type": "PostalAddress",
        addressLocality: loc(profile.location, lang),
        addressCountry: "HK",
      },
      affiliation: {
        "@type": "CollegeOrUniversity",
        name: "The University of Hong Kong",
        url: "https://www.hku.hk/",
      },
      knowsAbout: profile.stack.map((g) => g.items).flat(),
      sameAs: profile.links.map((l) => l.url),
    },
  };
}

function projectJsonLd(project, lang) {
  const source = project.links.find((l) => l.url.includes("github.com"));
  const base = {
    "@context": "https://schema.org",
    "@type": source ? "SoftwareSourceCode" : "CreativeWork",
    name: loc(project.title, lang),
    description: loc(project.summary, lang),
    inLanguage: lang,
    dateCreated: String(project.year),
    author: {
      "@type": "Person",
      name: loc(profile.name, lang),
      url: canonical(lang),
    },
    url: canonical(lang, `projects/${project.slug}/`),
  };
  if (source) base.codeRepository = source.url;
  return base;
}

// ------------------------------------------------------------------- fragments

// The landing page stopped rendering the full stack and the "now" list — both
// live on the CV and the project hub now — so their renderers went with them.

// A project shows a still from its own clip when it has one, and a generated
// cover when it does not. Failing loudly beats shipping a blank tile.
function posterFor(project) {
  if (project.media?.poster) return project.media.poster;
  const rel = `assets/covers/${project.slug}.svg`;
  if (!fs.existsSync(path.join(ROOT, rel))) {
    throw new BuildError(
      `No still and no cover for "${project.slug}". Run: node scripts/covers.mjs`,
    );
  }
  return `/${rel}`;
}

function projectLink(project, lang) {
  // The product site is the canonical destination for Mac Agent Flow; the
  // portfolio page remains as a case study for direct links.
  if (project.slug === "mac-agent-flow") return PRODUCT_URL;
  return urlFor(lang, `projects/${project.slug}/`);
}

function featuredCard(project, lang) {
  const href = projectLink(project, lang);
  const poster = `<img src="${esc(posterFor(project))}" width="640" height="360" loading="lazy" alt="">`;
  return `<a class="card work-card" href="${esc(href)}">
          ${poster}
          <span class="work-year">${project.year}</span>
          <h3>${esc(loc(project.title, lang))}</h3>
          <p>${esc(loc(project.summary, lang))}</p>
          <p class="chips">${tagChips(project.tags)} ${statusBadge(strings, lang, project)}</p>
        </a>`;
}

function projectRow(project, lang) {
  const thumb = `<span class="row-thumb"><img src="${esc(posterFor(project))}" width="256" height="144" loading="lazy" decoding="async" alt=""></span>`;
  return `<li class="row">
          <a class="row-link" href="${esc(projectLink(project, lang))}">
            ${thumb}
            <span class="row-body">
              <span class="row-head">
                <span class="row-year">${project.year}</span>
                <span class="row-title">${esc(loc(project.title, lang))}</span>
              </span>
              <span class="row-role">${esc(loc(project.role, lang))}</span>
              <span class="row-sum">${esc(loc(project.summary, lang))}</span>
              <span class="row-tags">${tagChips(project.tags)}</span>
            </span>
            <span class="row-side">${statusBadge(strings, lang, project)}</span>
          </a>
        </li>`;
}

// A still, not a clip: the promo videos are gone from the site, but the frame
// each project was represented by is still the honest thing to show at the top
// of its page.
function stillBlock(project, lang) {
  const m = project.media;
  if (!m) return "";
  const more = m.more ?? [];
  const fig = (x) => `
      <figure class="still">
        <img src="${esc(x.src)}" width="${x.width ?? 1280}" height="${
          x.height ?? 720
        }" loading="lazy" decoding="async" alt="${esc(loc(x.alt, lang))}">
      </figure>`;
  // A gallery of further pages: each thumbnail opens the full image.
  const gallery = more.filter((x) => x.gallery);
  const galleryHtml = gallery.length
    ? `
      <div class="still-gallery${m.galleryLayout === "interfaces" ? " still-gallery--interfaces" : ""}">${gallery
        .map(
          (x) => `
        <figure${x.height > x.width ? ' class="portrait-still"' : ""}>
          <a href="${esc(x.src)}" target="_blank" rel="noopener"><img src="${esc(x.src)}" width="${
            x.width ?? 1280
          }" height="${x.height ?? 720}" loading="lazy" decoding="async" alt="${esc(loc(x.alt, lang))}"></a>${
            x.caption ? `
          <figcaption>${esc(loc(x.caption, lang))}</figcaption>` : ""
          }
        </figure>`,
        )
        .join("")}
      </div>`
    : "";
  const poster = m.poster ? `<figure class="still">
        <img src="${esc(m.poster)}" width="${m.width ?? 1280}" height="${
          m.height ?? 720
        }" loading="lazy" decoding="async" alt="${esc(m.alt ? loc(m.alt, lang) : loc(project.title, lang))}">
        ${m.caption ? `<figcaption>${esc(loc(m.caption, lang))}</figcaption>` : ""}
      </figure>` : "";
  return `${poster}${galleryHtml}${more
        .filter((x) => !x.gallery)
        .map(fig)
        .join("")}`;
}

function entryMeta(lang, { start, end, endLabel, expectedEnd, location, result }) {
  const parts = [];
  const from = isTodo(start) ? "" : start;
  const sameMonth = from && end === from;
  if (from) parts.push(from);
  if (sameMonth) {
    // a single-month entry is not a range
  } else if (end === "present") parts.push(t(strings, "cv.present", lang));
  else if (isTodo(end)) parts.push(t(strings, "cv.expected", lang));
  else if (end) parts.push(expectedEnd ? `${end} (${t(strings, "cv.expected", lang)})` : end);
  if (location) parts.push(loc(location, lang));
  if (result && !isTodo(result)) parts.push(result);
  return parts.join(" · ");
}

// --------------------------------------------------------------------- pages

function renderHome(lang) {
  const meta = metaFor(lang, "home");
  const contacts = [
    profile.email
      ? `<li><a href="mailto:${esc(profile.email)}"><span class="contact-name">${esc(
          t(strings, "contacts.email", lang),
        )}</span><span class="contact-handle">${esc(profile.email)}</span></a></li>`
      : "",
    profile.wechat
      ? `<li><button type="button" class="channel-copy" data-copy-text="${esc(
          profile.wechat,
        )}" data-copied-label="${esc(t(strings, "contacts.copied", lang))}"><span class="contact-name">${esc(
          t(strings, "contacts.wechat", lang),
        )}</span><span class="contact-handle">${esc(
          profile.wechat,
        )}</span><span class="copy-hint">${esc(t(strings, "contacts.copy", lang))}</span></button></li>`
      : "",
    ...profile.links.map(
      (l) => `<li><a href="${esc(l.url)}" rel="me noopener"><span class="contact-name">${esc(
        loc(l.label, lang),
      )}</span><span class="contact-handle">${esc(l.handle)}</span></a></li>`,
    ),
  ]
    .filter(Boolean)
    .join("\n          ");

  // A landing page, not a second index: one paragraph and three ways out. The
  // depth lives on the pages this one points at.
  const routes = [
    { path: "projects/", label: t(strings, "nav.projects", lang), solid: true },
    { path: "cv/", label: t(strings, "nav.cv", lang), solid: false },
    { path: "#business", label: t(strings, "nav.business", lang), solid: false },
  ];
  const business = resume.experience
    .filter((e) => e.business)
    .map((e) => `<li class="business-entry">
          <div>
            <h3>${esc(loc(e.business, lang))}</h3>
            <p class="entry-meta">${esc(entryMeta(lang, e))}</p>
            <p>${esc(loc(e.summary, lang))}</p>
          </div>
          <a class="btn" href="${esc(experienceUrl(lang, e.link.url))}">${esc(loc(e.link.label, lang))} →</a>
        </li>`)
    .join("\n        ");

  const body = `<section class="section hero" id="about">
      <div class="wrap">
        ${marker(strings, "section.about", lang)}
        <div class="hero-top">
          <picture>
            <source srcset="/assets/onezion-avatar.webp" type="image/webp">
            <img class="avatar" src="/assets/onezion-avatar.png" width="176" height="176" alt="${esc(
              loc(profile.photoAlt, lang),
            )}">
          </picture>
          <div>
            <h1>${esc(loc(profile.name, lang))}</h1>
            <p class="headline">${esc(loc(profile.headline, lang))}</p>
            <p class="tagline">${esc(loc(profile.tagline, lang))}</p>
          </div>
        </div>
        <div class="hero-intro">
          ${profile.bio
            .filter((paragraph) => paragraph[lang])
            .map((paragraph) => `<p class="lede">${esc(loc(paragraph, lang))}</p>`)
            .join("\n          ")}
          ${profile.bioNote ? `<p class="bio-note">${esc(loc(profile.bioNote, lang))}</p>` : ""}
          <ul class="lede-points" role="list">
            ${profile.bioPoints
              .map((point) => `<li>${esc(loc(point, lang))}</li>`)
              .join("\n            ")}
          </ul>
        </div>
        <nav class="home-routes" aria-label="${esc(t(strings, "home.routesLabel", lang))}">
          ${routes
            .map(
              (r) =>
                `<a class="btn${r.solid ? " btn-solid" : ""}" href="${esc(
                  urlFor(lang, r.path),
                )}">${esc(r.label)} →</a>`,
            )
            .join("\n          ")}
        </nav>
        <div class="home-channels">
          <span class="home-channels-label">${esc(t(strings, "contacts.note", lang))}</span>
          <ul class="channels" aria-label="${esc(t(strings, "section.contacts", lang))}">
            ${contacts}
          </ul>
        </div>
      </div>
    </section>

    <section class="section" id="business">
      <div class="wrap">
        ${marker(strings, "section.business", lang)}
        <ul class="business-list">
        ${business}
        </ul>
      </div>
    </section>

    <section class="section" id="flagship">
      <div class="wrap-wide">
        ${marker(strings, "section.work", lang)}
        <div class="work-grid">
        ${featuredProjects.map((p) => featuredCard(p, lang)).join("\n        ")}
        </div>
        <p class="more">
          <a class="btn" href="${esc(urlFor(lang, "projects/"))}">${esc(
            t(strings, "home.workMore", lang),
          )} →</a>
          <a class="btn" href="/advx-research.html">AdventureX 2026 dossier</a>
          <a class="btn" href="/projects/coding-vibe/">Coding Vibe</a>
        </p>
      </div>
    </section>

    `;

  return page({
    lang,
    path: "",
    title: meta.title,
    description: meta.description,
    body,
    strings,
    profile,
    reviewed,
    jsonLd: [personJsonLd(lang)],
    extraScript: CHANNEL_COPY_SCRIPT,
  });
}

function renderCv(lang) {
  const meta = metaFor(lang, "cv");

  const education = resume.education
    .map((e) => {
      const gpa =
        !e.gpa || isTodo(e.gpa)
          ? ""
          : `<p class="entry-note">${esc(t(strings, "cv.gpa", lang))}: ${esc(e.gpa)}</p>`;
      const programmes = (e.programmes ?? []).map((p) => esc(loc(p, lang))).join("<br>");
      const highlights = e.highlights?.length
        ? `<ul>${e.highlights.map((h) => `<li>${esc(loc(h, lang))}</li>`).join("")}</ul>`
        : "";
      const link = e.link
        ? `<p class="entry-note"><a href="${esc(e.link.url)}" rel="noopener">${esc(loc(e.link.label, lang))}</a></p>`
        : "";
      return `<article class="entry">
          <h3>${esc(loc(e.org, lang))}${
            e.title ? ` <span class="org">· ${esc(loc(e.title, lang))}</span>` : ""
          }</h3>
          <p class="entry-meta">${esc(entryMeta(lang, e))}</p>
          ${programmes ? `<p class="entry-title">${programmes}</p>` : ""}
          <p>${esc(loc(e.summary, lang))}</p>
          ${highlights}
          ${link}
          ${gpa}
        </article>`;
    })
    .join("\n        ");

  const experience = resume.experience
    .map(
      (e) => `<article class="entry">
          <h3>${esc(loc(e.title, lang))} · ${esc(loc(e.org, lang))}</h3>
          <p class="entry-meta">${esc(entryMeta(lang, e))}</p>
          <p>${esc(loc(e.summary, lang))}</p>
          ${
            e.highlights?.length
              ? `<ul>${e.highlights.map((h) => `<li>${esc(loc(h, lang))}</li>`).join("")}</ul>`
              : ""
          }
          ${
            e.link
              ? `<p class="entry-link"><a href="${esc(experienceUrl(lang, e.link.url))}" rel="noopener">${esc(
                  loc(e.link.label, lang),
                )}</a></p>`
              : ""
          }
        </article>`,
    )
    .join("\n        ");

  const awards = resume.awards
    .map(
      (a) => `<article class="entry">
          <h3>${esc(loc(a.title, lang))}</h3>
          <p class="entry-meta">${esc(loc(a.org, lang))} · ${esc(a.year)}${
            isTodo(a.result) ? "" : ` · ${esc(a.result)}`
          }</p>
          <p>${esc(loc(a.summary, lang))}</p>
        </article>`,
    )
    .join("\n        ");

  const skills = resume.skills
    .map(
      (s) => `<div class="skill-group">
          <h3>${esc(loc(s.group, lang))}</h3>
          <p class="chips">${s.items.map((i) => `<span class="chip">${esc(i)}</span>`).join("")}</p>
        </div>`,
    )
    .join("\n        ");

  const languages = resume.languages
    .filter((l) => !isTodo(l.level))
    .map(
      (l) => `<li><span>${esc(loc(l.name, lang))}</span><span class="muted">${esc(
        loc(l.level, lang),
      )}</span></li>`,
    )
    .join("");

  const certifications = resume.certifications.length
    ? resume.certifications
        .map((c) => `<li><span>${esc(loc(c.name, lang))}</span><span class="muted">${esc(c.year)}</span></li>`)
        .join("")
    : "";

  const body = `<section class="section">
      <div class="wrap">
        <h1>${esc(loc(profile.name, lang))}</h1>
        <p class="lede">${esc(t(strings, "cv.lede", lang))}</p>
        <p class="formats">
          <a class="btn" href="/cv/${lang}.html">${esc(t(strings, "cv.print", lang))}</a>
          <a class="btn" href="/cv/${lang}.md">${esc(t(strings, "cv.markdown", lang))}</a>
        </p>
        <p class="section-note">${esc(t(strings, "cv.note", lang))}</p>

        <h2 class="marker"><span class="hash" aria-hidden="true">#</span>${esc(t(strings, "cv.education", lang))}</h2>
        ${education}

        <h2 class="marker"><span class="hash" aria-hidden="true">#</span>${esc(t(strings, "cv.experience", lang))}</h2>
        ${experience}
${
  resume.awards.length
    ? `
        <h2 class="marker"><span class="hash" aria-hidden="true">#</span>${esc(t(strings, "cv.awards", lang))}</h2>
        ${awards}
`
    : ""
}

        <h2 class="marker"><span class="hash" aria-hidden="true">#</span>${esc(t(strings, "cv.skills", lang))}</h2>
        <div class="skills">
        ${skills}
        </div>

        <h2 class="marker"><span class="hash" aria-hidden="true">#</span>${esc(t(strings, "cv.languages", lang))}</h2>
        <ul class="plain">${languages}</ul>

        ${
          certifications
            ? `<h2 class="marker"><span class="hash" aria-hidden="true">#</span>${esc(t(strings, "cv.certifications", lang))}</h2>
        <ul class="plain">${certifications}</ul>`
            : ""
        }

        <h2 class="marker"><span class="hash" aria-hidden="true">#</span>${esc(t(strings, "cv.contact", lang))}</h2>
        <ul class="plain">${profile.links
          .map(
            (l) =>
              `<li><span>${esc(loc(l.label, lang))}</span><span class="muted">${esc(l.url)}</span></li>`,
          )
          .join("")}</ul>
      </div>
    </section>`;

  return page({
    lang,
    path: "cv/",
    title: meta.title,
    description: meta.description,
    body,
    strings,
    profile,
    reviewed,
    jsonLd: [personJsonLd(lang)],
  });
}

const GROUP_ORDER = ["flagship", "internship", "personal"];

function projectIndexGroups(lang) {
  return GROUP_ORDER.map((key) => ({
    key,
    items: key === "flagship"
      ? featuredProjects
      : projects.filter((p) => (p.group || "personal") === key).sort(byProjectRank),
  }))
    .filter((g) => g.items.length)
    .map(
      ({ key, items }) => `<h2 class="marker group-head"><span class="hash" aria-hidden="true">#</span>${esc(
        t(strings, `projects.group.${key}`, lang),
      )}<span class="group-count">${items.length}</span></h2>
        <ul class="rows">
        ${items.map((p) => projectRow(p, lang)).join("\n        ")}
        </ul>`,
    )
    .join("\n        ");
}

function renderProjectIndex(lang) {
  const meta = metaFor(lang, "projects");
  const body = `<section class="section">
      <div class="wrap-wide">
        <h1>${esc(t(strings, "projects.heading", lang))}</h1>
        <p class="lede">${esc(t(strings, "projects.lede", lang))}</p>
        <p class="section-note">${esc(
          t(strings, "projects.countLabel", lang, { n: projects.length }),
        )} · ${esc(t(strings, "projects.privateNote", lang))}</p>
        <p class="section-note">${esc(t(strings, "projects.hubNote", lang))}</p>
        ${projectIndexGroups(lang)}
      </div>
    </section>`;
  return page({
    lang,
    path: "projects/",
    title: meta.title,
    description: meta.description,
    body,
    strings,
    profile,
    reviewed,
  });
}

function projectWriteup(writeup, lang) {
  return `<div class="prose project-writeup" lang="en">
          <p class="proj-links">${writeup.links.map(({ label, url }) =>
            `<a class="btn" href="${esc(url)}">${esc(label)}</a>`).join("")}</p>
          <h2>${esc(writeup.heading)}</h2>
          ${paragraphs(writeup.intro, lang)}
          ${writeup.sections.map(({ heading, body }) => `<section>
            <h3>${esc(heading)}</h3>
            ${paragraphs(body, lang)}
          </section>`).join("\n          ")}
          ${paragraphs(writeup.closing, lang)}
        </div>`;
}

function projectOverview(project, lang) {
  return `<h2 class="marker"><span class="hash" aria-hidden="true">#</span>${esc(t(strings, "project.what", lang))}</h2>
          <p>${esc(loc(project.what, lang))}</p>
          <h2 class="marker"><span class="hash" aria-hidden="true">#</span>${esc(t(strings, "project.why", lang))}</h2>
          <p>${esc(loc(project.why, lang))}</p>
          ${project.challenge ? `<h2 class="marker"><span class="hash" aria-hidden="true">#</span>${esc(
            t(strings, "project.challenge", lang),
          )}</h2><p>${esc(loc(project.challenge, lang))}</p>` : ""}
          <h2 class="marker"><span class="hash" aria-hidden="true">#</span>${esc(t(strings, "project.highlights", lang))}</h2>
          <ul class="highlight-list">${project.highlights.map((h) =>
            `<li class="highlight"><p>${esc(loc(h, lang))}</p></li>`).join("")}</ul>`;
}

// Inline subscription form shared by the OneDSE page and the blog. The list
// and project are explicit; the endpoint is the one configurable constant in
// data/signup.json (`endpoint`), emitted here as SIGNUP_ENDPOINT.
function signupBlock(signup, listId, lang, source, atEnd = false) {
  const list = signup.lists[listId];
  if (!list) throw new BuildError(`Unknown signup list: ${listId}`);
  const uid = `signup-${listId}-${atEnd ? "end" : "top"}`;
  return `<div class="signup${atEnd ? " signup--end" : ""}">
          <form class="signup-form" data-subscribe-form data-list="${esc(listId)}" data-project="${esc(list.project)}" data-source="${esc(source)}" data-locale="${esc(lang)}" data-success="${esc(loc(list.success, lang))}" data-error="${esc(loc(list.error, lang))}" data-invalid="${esc(loc(list.invalid, lang))}" novalidate>
            <label class="signup-label" for="${esc(uid)}">${esc(t(strings, "signup.emailLabel", lang))}</label>
            <div class="signup-row">
              <input class="signup-input" id="${esc(uid)}" name="email" type="email" inputmode="email" autocomplete="email" autocapitalize="none" spellcheck="false" placeholder="${esc(t(strings, "signup.placeholder", lang))}" required aria-describedby="${esc(uid)}-note ${esc(uid)}-status">
              <button class="btn btn-solid signup-submit" type="submit" data-sending-label="${esc(t(strings, "signup.sending", lang))}">${esc(loc(list.button, lang))}</button>
            </div>
            <p class="signup-note" id="${esc(uid)}-note">${esc(loc(list.note, lang))}</p>
            <p class="signup-status" id="${esc(uid)}-status" role="status" aria-live="polite"></p>
          </form>
        </div>`;
}

function signupScript(endpoint) {
  const endpointJson = JSON.stringify(endpoint || "").replace(/</g, "\\u003c");
  return `<script>(function(){
var SIGNUP_ENDPOINT = ${endpointJson};
var EMAIL_RE = /^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$/;
var forms = [].slice.call(document.querySelectorAll("[data-subscribe-form]"));
function setStatus(form, status, message, state) {
  status.textContent = message;
  if (state) {
    form.setAttribute("data-state", state);
    status.setAttribute("data-state", state);
  } else {
    form.removeAttribute("data-state");
    status.removeAttribute("data-state");
  }
}
forms.forEach(function(form){
  var input = form.querySelector("input[type=email]");
  var button = form.querySelector("button[type=submit]");
  var status = form.querySelector(".signup-status");
  if (!input || !button || !status) return;
  var label = button.textContent;
  var sendingLabel = button.getAttribute("data-sending-label") || label;
  var busy = false;
  function resetControls() {
    input.readOnly = false;
    input.disabled = false;
    button.disabled = false;
    button.textContent = label;
    form.removeAttribute("aria-busy");
  }
  input.addEventListener("input", function(){
    if (input.getAttribute("aria-invalid") === "true") {
      input.removeAttribute("aria-invalid");
      if (form.getAttribute("data-state") === "error") setStatus(form, status, "", "");
    }
  });
  form.addEventListener("submit", function(event){
    event.preventDefault();
    if (busy || form.getAttribute("data-state") === "success") return;
    var email = input.value.trim();
    if (email.length > 254 || !EMAIL_RE.test(email)) {
      input.setAttribute("aria-invalid", "true");
      setStatus(form, status, form.getAttribute("data-invalid") || "", "error");
      input.focus();
      return;
    }
    if (!SIGNUP_ENDPOINT) {
      setStatus(form, status, form.getAttribute("data-error") || "", "error");
      input.focus();
      return;
    }
    busy = true;
    form.setAttribute("aria-busy", "true");
    form.setAttribute("data-state", "loading");
    status.removeAttribute("data-state");
    status.textContent = "";
    input.readOnly = true;
    button.disabled = true;
    button.textContent = sendingLabel;
    fetch(SIGNUP_ENDPOINT, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        email: email,
        list: form.getAttribute("data-list") || "",
        project: form.getAttribute("data-project") || "",
        source: form.getAttribute("data-source") || "",
        locale: form.getAttribute("data-locale") || "en"
      })
    }).then(function(res){
      return res.json().catch(function(){ return {}; }).then(function(data){
        busy = false;
        form.removeAttribute("aria-busy");
        if (res.ok) {
          input.value = "";
          input.removeAttribute("aria-invalid");
          input.disabled = true;
          button.disabled = true;
          button.textContent = label;
          setStatus(form, status, form.getAttribute("data-success") || "", "success");
          return;
        }
        var invalid = res.status === 400 && data && data.error === "invalid_email";
        if (invalid) input.setAttribute("aria-invalid", "true");
        resetControls();
        setStatus(form, status, form.getAttribute(invalid ? "data-invalid" : "data-error") || "", "error");
        input.focus();
      });
    }, function(){
      busy = false;
      resetControls();
      setStatus(form, status, form.getAttribute("data-error") || "", "error");
      input.focus();
    });
  });
});
})();</script>`;
}

const BLOG_FILTER_SCRIPT = `<script>(function(){
var buttons = [].slice.call(document.querySelectorAll("[data-post-filter]"));
var rows = [].slice.call(document.querySelectorAll("[data-post-type]"));
var empty = document.querySelector("[data-post-filter-empty]");
if (!buttons.length) return;
function apply(filter) {
  for (var i = 0; i < buttons.length; i++) {
    buttons[i].setAttribute("aria-pressed", buttons[i].getAttribute("data-post-filter") === filter ? "true" : "false");
  }
  var shown = 0;
  for (var j = 0; j < rows.length; j++) {
    var match = filter === "all" || rows[j].getAttribute("data-post-type") === filter;
    rows[j].hidden = !match;
    if (match) shown++;
  }
  if (empty) empty.hidden = !(rows.length > 0 && shown === 0);
}
for (var k = 0; k < buttons.length; k++) {
  buttons[k].addEventListener("click", function () { apply(this.getAttribute("data-post-filter")); });
}
})();</script>`;

// Project-specific sections in place of the standard what/why/highlights
// overview, for pages whose story is a sequence or a status rather than a spec.
function projectSections(project, lang) {
  return project.sections
    .map((s) => {
      const label = s.label
        ? `<p class="section-label"><span class="badge">${esc(loc(s.label, lang))}</span></p>`
        : "";
      const steps = s.steps?.length
        ? `<ol class="flow">${s.steps
            .map(
              (step) =>
                `<li><h3>${esc(loc(step.label, lang))}</h3><p>${esc(
                  loc(step.text, lang),
                )}</p></li>`,
            )
            .join("")}</ol>`
        : "";
      const loop = s.loop ? `<p class="flow-loop">${esc(loc(s.loop, lang))}</p>` : "";
      return `<section class="project-part">
          <h2 class="marker"><span class="hash" aria-hidden="true">#</span>${esc(
            loc(s.heading, lang),
          )}</h2>
          ${label}
          ${paragraphs(s.body ?? [], lang)}
          ${steps}
          ${loop}
        </section>`;
    })
    .join("\n          ");
}

function renderProject(project, lang) {
  const title = loc(project.title, lang);
  const description = loc(project.summary, lang);
  const idx = projects.indexOf(project);
  const prev = projects[idx - 1];
  const next = projects[idx + 1];
  const links = project.links.length
    ? `<p class="proj-links">${project.links
        .map((l) => {
          // The ↗ arrow means "this leaves the site" — so it only appears on
          // links that actually do.
          const external = /^https?:/i.test(l.url);
          return `<a class="btn" href="${esc(l.url)}"${
            external ? ' rel="noopener"' : ""
          }>${esc(loc(l.label, lang))}${external ? " ↗" : ""}</a>`;
        })
        .join("")}</p>`
    : "";

  const body = `<article class="section project-page">
      <div class="wrap">
        <p class="back"><a href="${esc(urlFor(lang, "projects/"))}">← ${esc(
          t(strings, "project.back", lang),
        )}</a></p>
        ${
          project.logo
            ? `<img class="project-mark" src="${esc(project.logo.src)}" width="${
                project.logo.width ?? 72
              }" height="${project.logo.height ?? 72}" loading="lazy" decoding="async" alt="${esc(
                loc(project.logo.alt, lang),
              )}">`
            : ""
        }
        <h1>${esc(title)}</h1>
        ${project.writeup ? "" : `<p class="lede">${esc(description)}</p>`}
        <dl class="facts">
          <div><dt>${esc(t(strings, "project.year", lang))}</dt><dd>${project.year}</dd></div>
          <div><dt>${esc(t(strings, "project.role", lang))}</dt><dd>${esc(
            loc(project.role, lang),
          )}</dd></div>
          <div><dt>${esc(t(strings, "project.status", lang))}</dt><dd>${statusBadge(
            strings,
            lang,
            project,
          )} <span class="muted">${esc(
            t(strings, `visibility.${project.visibility}`, lang),
          )}</span></dd></div>
        </dl>
        ${
          project.statusNote
            ? `<p class="project-status">${esc(loc(project.statusNote, lang))}</p>`
            : ""
        }
        ${project.signup ? signupBlock(signup, project.signup, lang, `projects/${project.slug}/`) : ""}
        ${links}
        ${
          project.now
            ? `<p class="project-now"><a href="${esc(project.now.url)}">${esc(
                loc(project.now.label, lang),
              )}</a></p>`
            : ""
        }
        ${project.writeup ? projectWriteup(project.writeup, lang) : ""}
        ${stillBlock(project, lang)}
        <div class="prose">
          ${
            project.sections?.length
              ? projectSections(project, lang)
              : project.writeup
                ? ""
                : projectOverview(project, lang)
          }
          <h2 class="marker"><span class="hash" aria-hidden="true">#</span>${esc(t(strings, "project.evidence", lang))}</h2>
          <ul class="evidence">${project.evidence
            .map(
              (e) =>
                `<li>${esc(loc(e.text, lang))}<span class="src">${esc(e.source)}</span></li>`,
            )
            .join("")}</ul>
        </div>
        ${project.signup ? signupBlock(signup, project.signup, lang, `projects/${project.slug}/`, true) : ""}
        <nav class="pager" aria-label="Projects">
          ${
            prev
              ? `<a href="${esc(urlFor(lang, `projects/${prev.slug}/`))}">← ${esc(
                  t(strings, "project.prev", lang),
                )} · ${esc(loc(prev.title, lang))}</a>`
              : "<span></span>"
          }
          ${
            next
              ? `<a href="${esc(urlFor(lang, `projects/${next.slug}/`))}">${esc(
                  t(strings, "project.next", lang),
                )} · ${esc(loc(next.title, lang))} →</a>`
              : "<span></span>"
          }
        </nav>
      </div>
    </article>`;

  return page({
    lang,
    path: `projects/${project.slug}/`,
    title: t(strings, "meta.title.project", lang, { title }),
    description,
    body,
    strings,
    profile,
    reviewed,
    jsonLd: [projectJsonLd(project, lang)],
    extraScript: project.signup ? signupScript(signup.endpoint) : "",
    path: `projects/${project.slug}/`,
  });
}

function postTypeLabel(type, lang) {
  return t(strings, `blog.type.${type}`, lang);
}

function postRow(post, lang) {
  const external = post.url && /^https?:/i.test(post.url);
  const title = `<span class="post-title">${esc(loc(post.title, lang))}</span>`;
  const meta = `<span class="post-meta"><span class="badge post-type">${esc(
    postTypeLabel(post.type, lang),
  )}</span>${post.date ? `<span class="post-date">${esc(post.date)}</span>` : ""}</span>`;
  const summary = post.summary ? `<p>${esc(loc(post.summary, lang))}</p>` : "";
  const inner = `${title}${meta}${summary}`;
  return post.url
    ? `<li class="post-row" data-post-type="${esc(post.type)}"><a href="${esc(post.url)}"${
        external ? ' rel="noopener"' : ""
      }>${inner}</a></li>`
    : `<li class="post-row" data-post-type="${esc(post.type)}">${inner}</li>`;
}

function blogFilters(lang) {
  const counts = {};
  for (const type of BLOG_TYPES) counts[type] = posts.filter((p) => p.type === type).length;
  const chip = (id, label, count) =>
    `<button type="button" class="chip post-filter" data-post-filter="${esc(id)}" aria-pressed="${
      id === "all" ? "true" : "false"
    }">${esc(label)} <span class="filter-count">${count}</span></button>`;
  return `<div class="post-filters" role="group" aria-label="${esc(
    t(strings, "blog.filterLabel", lang),
  )}">
          ${chip("all", t(strings, "blog.type.all", lang), posts.length)}
          ${BLOG_TYPES.map((type) => chip(type, postTypeLabel(type, lang), counts[type])).join("\n          ")}
        </div>`;
}

function renderBlog(lang) {
  const meta = metaFor(lang, "blog");
  const list = posts.length
    ? `<ul class="post-list">${posts.map((post) => postRow(post, lang)).join("\n          ")}</ul>
        <p class="empty-state" data-post-filter-empty hidden>${esc(t(strings, "blog.filterEmpty", lang))}</p>`
    : `<p class="empty-state">${esc(t(strings, "blog.empty", lang))}</p>`;
  const body = `<section class="section">
      <div class="wrap">
        <h1>${esc(t(strings, "blog.heading", lang))}</h1>
        <p class="lede">${esc(t(strings, "blog.intro", lang))}</p>
        ${marker(strings, "blog.posts", lang)}
        ${blogFilters(lang)}
        ${list}
        <div class="blog-subscribe">
          ${marker(strings, "blog.subscribe", lang)}
          ${signupBlock(signup, "blog", lang, "blog/")}
        </div>
      </div>
    </section>`;
  return page({
    lang,
    path: "blog/",
    title: meta.title,
    description: meta.description,
    body,
    strings,
    profile,
    reviewed,
    extraScript: signupScript(signup.endpoint) + BLOG_FILTER_SCRIPT,
  });
}

const HIRE_SCRIPT = `<script>(function(){var b=document.querySelector("[data-copy]");if(!b)return;var el=document.getElementById(b.getAttribute("data-copy"));if(!el)return;var label=b.textContent;b.addEventListener("click",function(){var done=function(){b.textContent=b.getAttribute("data-copied-label")||label;setTimeout(function(){b.textContent=label},2000);};if(navigator.clipboard&&navigator.clipboard.writeText){navigator.clipboard.writeText(el.textContent).then(done,function(){done()})}else{var r=document.createRange();r.selectNodeContents(el);var s=getSelection();s.removeAllRanges();s.addRange(r);done()}})})();</script>`;

function sectionHeading(label) {
  return `<h2 class="marker"><span class="hash" aria-hidden="true">#</span>${esc(label)}</h2>`;
}

function offerCard(o, lang) {
  return `<li class="offer card">
          <div class="offer-head">
            <h3>${esc(loc(o.title, lang))}</h3>
            <p class="offer-price">${esc(o.price)}</p>
          </div>
          <p class="offer-days">${esc(loc(o.days, lang))}</p>
          <p class="done"><span class="done-label">${esc(
            t(strings, "hire.doneLabel", lang),
          )}</span> ${esc(loc(o.done, lang))}</p>
          <ul class="offer-list">
            ${o.items.map((i) => `<li>${esc(loc(i, lang))}</li>`).join("\n            ")}
          </ul>
        </li>`;
}

// Site-relative demo links ("/x/") follow the page language; absolute URLs pass through.
const demoUrl = (lang, url) => (url.startsWith("/") && !url.startsWith("/demos/") && !url.startsWith("/yellow-sheep/") ? urlFor(lang, url.slice(1)) : url);

function demoCard(d, lang, { compact = false } = {}) {
  const tags = d.tags
    .map((k) => `<span class="chip">${esc(loc(demos.tags[k], lang))}</span>`)
    .join("");
  const badge = d.badge ? `<span class="badge">${esc(loc(demos.badges[d.badge], lang))}</span>` : "";
  const second = d.secondary
    ? `<a class="demo-second" href="${esc(demoUrl(lang, d.secondary.url))}">${esc(loc(d.secondary.label, lang))} →</a>`
    : "";
  // The proof line leads; the title is the whole-card link. No ordinal, no
  // repeated "Try it" button: the card itself is the action.
  return `<li class="card demo-card${compact ? " demo-card-compact" : ""}">
          <p class="demo-proof">${esc(loc(d.note, lang))}</p>
          <div class="demo-head">
            <h3><a class="demo-hit" href="${esc(demoUrl(lang, d.primary.url))}">${esc(loc(d.title, lang))}</a></h3>
            ${badge}
          </div>
          <p class="demo-tags">${tags}</p>
          ${second ? `<p class="demo-links">${second}</p>` : ""}
        </li>`;
}

function demoGroups(items, lang, { compact = false, heading = "h2" } = {}) {
  const groups = new Map();
  for (const d of items) {
    const key = d.tags[0] || "other";
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(d);
  }
  return [...groups.entries()]
    .map(([key, list]) => `<div class="demo-group">
          <${heading} class="demo-group-head">${esc(loc(demos.tags[key], lang))}<span class="demo-group-count">${list.length}</span></${heading}>
          <ul class="demo-grid">
          ${list.map((d) => demoCard(d, lang, { compact })).join("\n          ")}
          </ul>
        </div>`)
    .join("\n        ");
}

function renderDemos(lang) {
  const P = demos.page;
  const body = `<section class="section">
      <div class="wrap-wide">
        <p class="eyebrow">${esc(loc(P.eyebrow, lang))}</p>
        <h1>${esc(loc(P.heading, lang))}</h1>
        <p class="lede">${esc(loc(P.lede, lang))}</p>
        <p class="section-note">${esc(loc(P.note, lang))}</p>
        ${demoGroups(demos.items, lang)}
        <p class="more"><a class="btn" href="${esc(urlFor(lang, "hire/"))}#offers">${esc(
          loc(P.hireLink, lang),
        )} →</a></p>
      </div>
    </section>`;
  return page({
    lang,
    path: "demos/",
    title: loc(P.title, lang),
    description: loc(P.description, lang),
    body,
    strings,
    profile,
    reviewed,
  });
}

function renderHire(lang) {
  const meta = metaFor(lang, "hire");
  if (!profile.email) {
    throw new BuildError("profile.email is empty; the hire page needs an address to send to");
  }
  const mailto = `mailto:${profile.email}?subject=${encodeURIComponent(loc(hire.emailSubject, lang))}`;

  const stats = hire.stats
    .map((s) => `<div><dt>${esc(loc(s.label, lang))}</dt><dd>${esc(loc(s.value, lang))}</dd></div>`)
    .join("\n          ");

  // Both promises get the same visual weight, side by side, before anything else:
  // the standard you check against, and what happens when the file misses it.
  const guarantee = `
        <div class="guarantee" role="list">
          <div class="guarantee-cell" role="listitem">
            <p class="guarantee-label">${esc(loc(hire.guarantee.standardLabel, lang))}</p>
            <p class="guarantee-body">${esc(loc(hire.guarantee.standard, lang))}</p>
          </div>
          <div class="guarantee-cell" role="listitem">
            <p class="guarantee-label">${esc(loc(hire.guarantee.promiseLabel, lang))}</p>
            <p class="guarantee-body">${esc(loc(hire.guarantee.promise, lang))}</p>
          </div>
        </div>`;

  const jump = hire.jump
    .map((j) => `<a href="#${esc(j.id)}">${esc(loc(j.label, lang))}</a>`)
    .join("");

  const offers = hire.offers.map((o) => offerCard(o, lang)).join("\n        ");
  const build = hire.build.map((o) => offerCard(o, lang)).join("\n        ");

  const steps = hire.steps
    .map(
      (s, i) => `<li class="step">
          <span class="step-n" aria-hidden="true">${String(i + 1).padStart(2, "0")}</span>
          <div class="step-body">
            <h3>${esc(loc(s.title, lang))}</h3>
            <p>${esc(loc(s.body, lang))}</p>
          </div>
        </li>`,
    )
    .join("\n        ");

  const checks = hire.briefChecks.map((c) => `<li>${esc(loc(c, lang))}</li>`).join("\n          ");
  const template = loc(hire.briefTemplate, lang);

  const terms = hire.terms
    .map(
      (term) => `<div class="term">
          <dt>${esc(loc(term.label, lang))}</dt>
          <dd>${esc(loc(term.value, lang))}</dd>
        </div>`,
    )
    .join("\n          ");

  const proof = hire.proof
    .map(
      (p) => `<a class="card proof-card" href="${esc(urlFor(lang, `projects/${p.slug}/`))}">
          <h3>${esc(p.title)}</h3>
          <p>${esc(loc(p.note, lang))}</p>
        </a>`,
    )
    .join("\n        ");

  const demoCards = demoGroups(demos.items.filter((d) => d.hire), lang, { compact: true, heading: "h3" });

  const faq = hire.faq
    .map(
      (f) => `<details class="faq-item">
          <summary>${esc(loc(f.q, lang))}</summary>
          <p>${esc(loc(f.a, lang))}</p>
        </details>`,
    )
    .join("\n        ");

  const biggerPrices = hire.bigger.prices
    .map((p) => `<li>${esc(loc(p, lang))}</li>`)
    .join("");

  const body = `<section class="section hire-hero">
      <div class="wrap">
        <p class="eyebrow">${esc(loc(hire.eyebrow, lang))}</p>
        <h1>${esc(loc(hire.heading, lang))}</h1>
        <p class="lede">${esc(loc(hire.lede, lang))}</p>
        <dl class="hire-stats">
          ${stats}
        </dl>
        ${guarantee}
        <nav class="jump" aria-label="${esc(t(strings, "nav.hire", lang))}">${jump}</nav>
      </div>
    </section>

    <section class="section" id="offers">
      <div class="wrap-wide">
        ${sectionHeading(loc(hire.offersHeading, lang))}
        <p class="section-note">${esc(loc(hire.offersNote, lang))}</p>
        <ul class="offers">
        ${offers}
        </ul>
        <p class="price-note">${esc(loc(hire.priceNote, lang))}</p>

        <h2 class="marker build-head"><span class="hash" aria-hidden="true">#</span>${esc(
          loc(hire.buildHeading, lang),
        )}</h2>
        <p class="section-note">${esc(loc(hire.buildNote, lang))}</p>
        <ul class="offers offers-build">
        ${build}
        </ul>

        <div class="bigger">
          <h3>${esc(loc(hire.bigger.title, lang))}</h3>
          <p>${esc(loc(hire.bigger.body, lang))}</p>
          <ul class="bigger-prices">${biggerPrices}</ul>
          <p class="section-note">${esc(loc(hire.bigger.note, lang))}</p>
        </div>
      </div>
    </section>

    <section class="section" id="steps">
      <div class="wrap">
        ${sectionHeading(loc(hire.stepsHeading, lang))}
        <p class="section-note">${esc(loc(hire.stepsNote, lang))}</p>
        <ol class="steps">
        ${steps}
        </ol>
      </div>
    </section>


    <section class="section" id="proof">
      <div class="wrap-wide">
        ${sectionHeading(loc(hire.proofHeading, lang))}
        <p class="section-note">${esc(loc(hire.proofNote, lang))}</p>
        <div class="proof-grid">
        ${proof}
        </div>
        <p class="more"><a class="btn" href="${esc(
          urlFor(lang, "projects/"),
        )}">${esc(loc(hire.projectsMore, lang))} →</a></p>
      </div>
    </section>

    <section class="section" id="demos">
      <div class="wrap-wide">
        ${sectionHeading(loc(hire.demosHeading, lang))}
        <p class="section-note">${esc(loc(hire.demosNote, lang))}</p>
        ${demoCards}
        <p class="more"><a class="btn" href="${esc(urlFor(lang, "demos/"))}">${esc(
          loc(hire.demosMore, lang),
        )} →</a></p>
      </div>
    </section>

    <section class="section" id="terms">
      <div class="wrap">
        ${sectionHeading(loc(hire.termsHeading, lang))}
        <p class="section-note">${esc(loc(hire.termsNote, lang))}</p>
        <dl class="terms">
          ${terms}
        </dl>
      </div>
    </section>

    <section class="section" id="brief">
      <div class="wrap">
        ${sectionHeading(loc(hire.briefHeading, lang))}
        <p class="section-note">${esc(loc(hire.briefNote, lang))}</p>
        <div class="brief-grid">
          <ul class="checks">
          ${checks}
          </ul>
          <div class="template">
            <pre id="brief-text">${esc(template)}</pre>
            <button type="button" class="btn" data-copy="brief-text" data-copied-label="${esc(
              loc(hire.copiedLabel, lang),
            )}">${esc(loc(hire.copyLabel, lang))}</button>
          </div>
        </div>
      </div>
    </section>

    <section class="section" id="faq">
      <div class="wrap">
        ${sectionHeading(loc(hire.faqHeading, lang))}
        <p class="section-note">${esc(loc(hire.faqNote, lang))}</p>
        <div class="faq">
        ${faq}
        </div>
      </div>
    </section>

    <section class="section hire-contact" id="contact">
      <div class="wrap">
        ${sectionHeading(loc(hire.contactHeading, lang))}
        <p class="lede">${esc(loc(hire.contactNote, lang))}</p>
        <p class="formats">
          <a class="btn btn-solid" href="${esc(mailto)}">${esc(
            t(strings, "hire.emailCta", lang),
          )} →</a>
          <a class="btn" href="${esc(urlFor(lang, "projects/"))}">${esc(
            t(strings, "projects.heading", lang),
          )} →</a>
        </p>
        <p class="section-note">${esc(profile.email)}</p>
      </div>
    </section>`;

  return page({
    lang,
    path: "hire/",
    title: meta.title,
    description: meta.description,
    body,
    strings,
    profile,
    reviewed,
    extraScript: HIRE_SCRIPT,
  });
}

function render404() {
  const lang = "en";
  const meta = metaFor(lang, "404");
  const body = `<section class="section notfound">
      <div class="wrap">
        <picture>
          <source srcset="/assets/onezion.webp" type="image/webp">
          <img class="notfound-art" src="/assets/onezion.png" width="960" height="960" alt="${esc(
            loc(profile.photoAlt, lang),
          )}">
        </picture>
        <h1>${esc(t(strings, "notfound.heading", lang))}</h1>
        <p class="lede">${esc(t(strings, "notfound.body", lang))}</p>
        <p><a class="btn" href="/">${esc(t(strings, "notfound.back", lang))}</a></p>
      </div>
    </section>`;
  return page({
    lang,
    path: "404.html",
    title: meta.title,
    description: meta.description,
    body,
    strings,
    profile,
    reviewed,
    robots: "noindex",
    bodyClass: "is-404",
    alternateLinks: false,
    switchPath: '',
  });
}

// ------------------------------------------------------------------- writing

// Old project URLs that must keep resolving after a slug change. These are
// rendered on every build (never hand-copied into dist/) as canonical
// redirects: noindex, an instant refresh, and a visible link for browsers that
// ignore the refresh. The old path stays out of the sitemap.
const PRODUCT_URL = "https://onezion12344.github.io/mac-agent-flow-landing/";
const redirects = {
  "mac-closed-awake/": { to: PRODUCT_URL, title: "Mac Agent Flow" },
  "projects/mac-closed-awake/": { to: PRODUCT_URL, title: "Mac Agent Flow" },
  "projects/mac-agent-flow/": { to: PRODUCT_URL, title: "Mac Agent Flow" },
};

function renderRedirect({ to, title }) {
  const external = /^https?:\/\//.test(to);
  const target = external ? to : `/${to}`;
  const canonicalUrl = external ? to : BASE + target;
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<meta name="robots" content="noindex">
<link rel="canonical" href="${esc(canonicalUrl)}">
<meta http-equiv="refresh" content="0; url=${esc(target)}">
<link rel="stylesheet" href="/assets/tokens.css">
<style>
  body { margin: 0; min-height: 100vh; display: grid; place-items: center; padding: var(--sp-5); background: var(--bg); color: var(--text); font-family: var(--family); }
  p { margin: 0; color: var(--muted); }
  a { color: var(--text); text-underline-offset: 3px; }
</style>
</head>
<body>
<p>Moved to <a href="${esc(target)}">${esc(canonicalUrl)}</a>.</p>
</body>
</html>
`;
}

function write(relPath, contents) {
  const target = path.join(DIST, relPath);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, contents);
}

function copyLegacy() {
  const legacyFiles = [
    "advx-research.html",
    "builder-profile.html",
    "casual-research.html",
    "hku-leave-of-absence-max-registration-report.html",
    "moc-pilot-enterprises-piano-cars-report.html",
    "商务部试点企业-钢琴-卖车-研究报告.html",
    "projects/coding-vibe/index.html",
    "projects/coding-vibe/DOCS.md",
    "projects/casual-research/attachment-and-desire.html",
    "projects/casual-research/attraction-and-conflict.html",
    "projects/casual-research/conflict-styles.html",
    "projects/casual-research/self-love-vs-approval.html",
    "talks/hku-talent-2026/index.html",
  ];
  for (const rel of legacyFiles) {
    const src = path.join(ROOT, rel);
    if (!fs.existsSync(src)) throw new BuildError(`Legacy file missing: ${rel}`);
    write(rel, fs.readFileSync(src));
  }
  fs.cpSync(path.join(ROOT, "assets"), path.join(DIST, "assets"), { recursive: true });
}

function sitemap() {
  const generatedLastmod = lastmodFor(
    "data/i18n.json",
    "data/projects.json",
    "data/resume.json",
    "data/profile.json",
    "data/posts.json",
    "data/signup.json",
  );
  const entries = [];
  for (const lang of LANGS) {
    entries.push({ loc: canonical(lang.code), lastmod: generatedLastmod, priority: "1.0" });
    entries.push({ loc: canonical(lang.code, "cv/"), lastmod: generatedLastmod });
    entries.push({ loc: canonical(lang.code, "projects/"), lastmod: generatedLastmod });
    entries.push({ loc: canonical(lang.code, "blog/"), lastmod: generatedLastmod });
    entries.push({ loc: canonical(lang.code, "hire/"), lastmod: generatedLastmod });
    entries.push({ loc: canonical(lang.code, "demos/"), lastmod: generatedLastmod });
    for (const p of projects) {
      if (p.slug === "mac-agent-flow") continue;
      entries.push({ loc: canonical(lang.code, `projects/${p.slug}/`), lastmod: generatedLastmod });
    }
  }
  // Pages served from sibling repos (project Pages) and legacy research pages
  // are indexable too; nothing else links them into the sitemap automatically.
  entries.push(
    { loc: BASE + "/ultimate-connect/", lastmod: BUILD_DATE },
    { loc: BASE + "/ultimate-connect/story.html", lastmod: BUILD_DATE },
    { loc: BASE + "/advx-research.html", lastmod: lastmodFor("advx-research.html") },
    {
      loc: BASE + "/projects/coding-vibe/",
      lastmod: lastmodFor("projects/coding-vibe/index.html"),
    },
  );
  const body = entries
    .map(
      (e) =>
        `  <url>\n    <loc>${e.loc}</loc>\n    <lastmod>${e.lastmod}</lastmod>\n    <changefreq>monthly</changefreq>\n    <priority>${e.priority ?? "0.7"}</priority>\n  </url>`,
    )
    .join("\n");
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${body}\n</urlset>\n`;
}

function llmsTxt() {
  const flagship = featuredProjects;
  const link = (url, title, summary) =>
    `- [${title.replaceAll("[", "(").replaceAll("]", ")")}](${url}): ${summary}`;
  const lines = [
    "# Harry OneZion",
    "",
    `> ${loc(profile.tagline, "en")}`,
    "",
    `Canonical: ${BASE}/`,
    "Languages: en, zh-Hant, zh-Hans",
    `Last updated: ${BUILD_DATE}`,
    `Contact: ${profile.email}`,
    "",
    "## About",
    link(`${BASE}/`, "Home", "profile, bio and flagship work."),
    link(`${BASE}/cv/`, "CV", "education, experience and skills."),
    link(`${BASE}/blog/`, "Blog", "casual posts and a newsletter."),
    link(`${BASE}/hire/`, "Freelancing", "fixed-price data and automation work, HK$380–1,800."),
    link(`${BASE}/demos/`, "Demos", "working samples: spreadsheet cleanup, extraction, dashboards, agents, lectures."),
    "",
    "## Projects",
    ...flagship.map((p) =>
      link(
        p.slug === "mac-agent-flow" ? PRODUCT_URL : canonical("en", `projects/${p.slug}/`),
        loc(p.title, "en"),
        loc(p.summary, "en"),
      ),
    ),
    link(`${BASE}/projects/`, "Project hub", `all ${projects.length} projects.`),
    "",
    "## Products",
    link(
      PRODUCT_URL,
      "Mac Agent Flow",
      "native macOS menu-bar utility that keeps a Mac awake with the lid closed.",
    ),
    link(
      `${BASE}/ultimate-connect/`,
      "OneZion Connect demo",
      "serverless phone–computer bridge over WebRTC.",
    ),
    link(
      `${BASE}/ultimate-connect/story.html`,
      "OneZion Connect story",
      "how the bridge pairs two devices with no server.",
    ),
    "",
    "## Research",
    link(
      `${BASE}/advx-research.html`,
      "AdventureX 2026 dossier",
      "research dossier, 2026-07-19.",
    ),
    link(
      `${BASE}/projects/coding-vibe/`,
      "Coding Vibe",
      "always-on multi-agent coding companion.",
    ),
    "",
    "## Notes",
    "- All pages are static HTML; no JS is required to read the main claims.",
    "- Freelancing prices are in HKD.",
  ];
  return lines.join("\n") + "\n";
}

// --------------------------------------------------------------------- build

fs.rmSync(DIST, { recursive: true, force: true });
fs.mkdirSync(DIST, { recursive: true });

const generated = [];
for (const langMeta of LANGS) {
  const lang = langMeta.code;
  const pages = [
    ["", renderHome(lang)],
    ["cv/", renderCv(lang)],
    ["projects/", renderProjectIndex(lang)],
    ["blog/", renderBlog(lang)],
    ["hire/", renderHire(lang)],
    ["demos/", renderDemos(lang)],
    ...projects.map((p) => [`projects/${p.slug}/`, renderProject(p, lang)]),
  ];
  for (const [p, html] of pages) {
    write(fileFor(lang, p), html);
    generated.push(fileFor(lang, p));
  }
  // Old slugs of merged projects: a small redirect page, so earlier links keep working.
  for (const proj of projects) {
    for (const alias of proj.aliases ?? []) {
      const to = urlFor(lang, `projects/${proj.slug}/`);
      const html = `<!doctype html><html lang="${esc(lang)}"><head><meta charset="utf-8"><title>${esc(
        loc(proj.title, lang),
      )}</title><meta name="robots" content="noindex"><link rel="canonical" href="${esc(
        canonical(lang, `projects/${proj.slug}/`),
      )}"><meta http-equiv="refresh" content="0; url=${esc(to)}"></head><body><p><a href="${esc(
        to,
      )}">${esc(loc(proj.title, lang))}</a></p></body></html>\n`;
      write(fileFor(lang, `projects/${alias}/`), html);
      generated.push(fileFor(lang, `projects/${alias}/`));
    }
  }
}

write("404.html", render404());
generated.push("404.html");
for (const [from, redirect] of Object.entries(redirects)) {
  write(`${from}index.html`, renderRedirect(redirect));
  generated.push(`${from}index.html`);
}
write("sitemap.xml", sitemap());
write("llms.txt", llmsTxt());
write(
  "robots.txt",
  `User-agent: *
Allow: /

# AI crawlers: explicitly allowed for search, citation and training.
User-agent: GPTBot
Allow: /

User-agent: ClaudeBot
Allow: /

User-agent: PerplexityBot
Allow: /

User-agent: Google-Extended
Allow: /

User-agent: CCBot
Allow: /

Sitemap: ${BASE}/sitemap.xml
`,
);
write(".nojekyll", "");
copyLegacy();
fs.cpSync(path.join(ROOT, "yellow-sheep"), path.join(DIST, "yellow-sheep"), { recursive: true });
// Working demo previews. They are self-contained static pages, unindexed, and
// share the site's tokens rather than the generated three-language shell; the
// /demos/ index itself is generated from data/demos.json above.
fs.cpSync(path.join(ROOT, "demos"), path.join(DIST, "demos"), { recursive: true });
// Static sample pages under demo/ (e.g. demo/sales-dashboard/, PR #21) ship as-is once present.
if (fs.existsSync(path.join(ROOT, "demo"))) {
  fs.cpSync(path.join(ROOT, "demo"), path.join(DIST, "demo"), { recursive: true });
}

// ------------------------------------------------------------ link checking

const LEGACY_NOINDEX = [
  "casual-research.html",
  "hku-leave-of-absence-max-registration-report.html",
  "moc-pilot-enterprises-piano-cars-report.html",
  "商务部试点企业-钢琴-卖车-研究报告.html",
  "projects/casual-research/attachment-and-desire.html",
  "projects/casual-research/attraction-and-conflict.html",
  "projects/casual-research/conflict-styles.html",
  "projects/casual-research/self-love-vs-approval.html",
];

// CV documents are written by scripts/cv.mjs, which runs after this script and
// repeats the full link check once they exist.
const CV_DOCS = [/^\/cv\/[^/]+\.(?:html|md)$/];

const { fails: internalFails, legacyWarns } = checkLinks({
  dist: DIST,
  generated: new Set(generated),
  ignore: CV_DOCS,
});
const noindexMissing = checkNoindex(DIST, LEGACY_NOINDEX);

// ------------------------------------------------------------------ report

const sizes = generated.map((rel) => {
  const html = fs.statSync(path.join(DIST, rel)).size;
  const dir = path.dirname(path.join(DIST, rel));
  let css = 0;
  const tokens = path.join(DIST, "assets/tokens.css");
  const site = path.join(DIST, "assets/site.css");
  if (fs.existsSync(tokens)) css += fs.statSync(tokens).size;
  if (fs.existsSync(site)) css += fs.statSync(site).size;
  return { rel, kb: (html + css) / 1024 };
});
const biggest = sizes.sort((a, b) => b.kb - a.kb)[0];

const report = [
  `Built ${generated.length} pages for ${LANGS.length} languages into dist/.`,
  `Projects: ${projects.length} (${featuredProjects.length} featured).`,
  `Largest page with CSS: ${biggest.rel} at ${biggest.kb.toFixed(1)} KB.`,
  `Internal links: ${internalFails.length} broken in generated pages.`,
  `Legacy pages: ${legacyWarns.length} pre-existing unresolved internal links.`,
  `noindex missing on ${noindexMissing.length} personal-document page(s).`,
  `TODO(owner) fields: ${todos.length}.`,
  ...todos.map((x) => `  - ${x}`),
];
console.log(report.join("\n"));

if (legacyWarns.length) {
  console.log("\nLegacy link warnings (not generated by this build):");
  for (const w of legacyWarns.slice(0, 20)) console.log(`  ! ${w}`);
}
if (internalFails.length) {
  console.error("\nBroken internal links:");
  for (const f of internalFails) console.error(`  ✗ ${f}`);
}
if (noindexMissing.length) {
  console.error("\nMissing noindex:");
  for (const f of noindexMissing) console.error(`  ✗ ${f}`);
}
if (internalFails.length || noindexMissing.length) process.exit(1);
