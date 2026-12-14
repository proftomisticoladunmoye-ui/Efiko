// Efiko — prerender step. Runs AFTER `vite build` (see package.json build script). Writes:
//   - a static landing page per product          -> dist/<slug>/index.html
//   - a course hub per catalog course            -> dist/courses/<course>/index.html
//   - a content page per topic (real lesson text) -> dist/courses/<course>/<topic>/index.html
//   - a generated sitemap.xml + robots.txt (domain from seo/site.mjs)
// The logged-in app stays a SPA at "/"; these public pages are separate static documents.
import { mkdirSync, writeFileSync, readFileSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PAGES } from '../seo/pages.mjs';
import { renderPage, renderSitemap, renderRobots, renderHomeContent } from '../seo/render.mjs';
import { loadCourses, fetchPublishedCourses, mergeCourses, fetchPublishedPreps, fetchStorefronts } from '../seo/catalog.mjs';
import { renderCourseHub, renderTopicPage, contentRoutes } from '../seo/renderContent.mjs';
import { ACADEMY } from '../seo/guides.mjs';
import { renderAcademyItem, academyRoutes, academyIndexHtml } from '../seo/renderAcademy.mjs';
import { loadOriginals, renderOriginal, originalRoutes, originalsIndexHtml, originalPath } from '../seo/originals.mjs';
import { courseOgSvg, svgToPng } from '../seo/ogimage.mjs';
import { renderAbout, renderPrivacy, renderContact, aboutPath, privacyPath, contactPath } from '../seo/legal.mjs';
import { EXAMS } from '../src/examCatalog.js';
import { LEARNER_FAQ, CREATOR_FAQ } from '../src/faqData.js';

const dist = join(dirname(fileURLToPath(import.meta.url)), '..', 'dist');
const SYMBOL_SEO = { NGN: '₦', USD: '$', GHS: '₵', KES: 'KSh', ZAR: 'R', UGX: 'USh', TZS: 'TSh', RWF: 'FRw', XOF: 'CFA', EGP: 'E£', EUR: '€', GBP: '£' };
const writePage = (route, html) => {
  const dir = join(dist, route.replace(/^\//, ''));
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'index.html'), html, 'utf8');
};

// Catalog-driven content pages: static bundled catalog + (optionally) lecturer-published
// lessons from the live gateway. The fetch is best-effort — if the gateway is unreachable
// the build proceeds with the static catalog only. Set SEO_CONTENT_URL to override, or
// SEO_SKIP_PUBLISHED=1 to disable the fetch entirely (e.g. faster local builds).
const staticCourses = loadCourses();
let courses = staticCourses;
const gatewayUrl = process.env.SEO_CONTENT_URL || process.env.VITE_GATEWAY || 'https://efiko-gateway.onrender.com';
if (!process.env.SEO_SKIP_PUBLISHED) {
  // Generous timeout: the gateway is a separate Render service that may be cold at build time.
  const published = await fetchPublishedCourses(gatewayUrl, Number(process.env.SEO_FETCH_TIMEOUT_MS) || 30000);
  if (published && published.length) {
    courses = mergeCourses(staticCourses, published);
    console.log(`SEO: merged ${published.length} published course(s) from ${gatewayUrl}`);
  } else {
    console.log(`SEO: no published courses fetched (${gatewayUrl}) — using static catalog only`);
  }
}

// "Browse courses" section injected into the /courses product landing (internal linking).
const courseListHtml = courses.length
  ? `<section class="block"><h2>Browse courses</h2><ul class="topics">${courses.map((c) => `<li><a href="/courses/${c.slug}/">${c.university} ${c.course}</a><div class="t-sub">${c.topics.length} topic${c.topics.length !== 1 ? 's' : ''}</div></li>`).join('')}</ul></section>`
  : '';

// Per-course Open Graph images (1200×630 PNG) for rich social share previews. Fully
// build-safe: @resvg/resvg-js is an OPTIONAL dependency, so if it (or a usable font) isn't
// available the whole step is skipped and pages fall back to the default share image — the
// build never fails. Runs on Render where the rasterizer + system fonts are present.
const slugOf = (c) => originalPath(c).replace('/courses/', '');
let ogRasterizer = null;
try {
  const { Resvg } = await import('@resvg/resvg-js');
  const fontFiles = [];
  for (const rel of ['node_modules/dejavu-fonts-ttf/ttf/DejaVuSans-Bold.ttf', 'node_modules/dejavu-fonts-ttf/ttf/DejaVuSans.ttf']) {
    const abs = join(dist, '..', rel);
    if (existsSync(abs)) fontFiles.push(abs);
  }
  ogRasterizer = { Resvg, fontFiles };
  console.log(`SEO: OG image rasterizer ready (${fontFiles.length} bundled font file(s)${fontFiles.length ? '' : ' — system fonts'})`);
} catch (e) {
  console.log(`SEO: per-course OG images skipped (@resvg/resvg-js unavailable) — default share image will be used [${e.code || e.message}]`);
}
function ogImageFor(course) {
  if (!ogRasterizer) return null;
  try {
    const png = svgToPng(courseOgSvg(course), ogRasterizer);
    const slug = slugOf(course);
    mkdirSync(join(dist, 'og'), { recursive: true });
    writeFileSync(join(dist, 'og', `${slug}.png`), png);
    return `/og/${slug}.png`;
  } catch (e) {
    console.warn(`SEO: OG image failed for "${course.title}": ${e.message}`);
    return null;
  }
}

// EFIKO Originals — one indexable page per bundled course (+ its own OG image when available).
const originals = loadOriginals();
let ogCount = 0;
for (const c of originals) {
  const og = ogImageFor(c);
  if (og) ogCount++;
  writePage(originalPath(c), renderOriginal(c, og));
}

// Product landing pages (inject free Originals + course list into /courses, guides into /academy).
const injected = { '/courses': originalsIndexHtml(originals) + courseListHtml, '/academy': academyIndexHtml() };
for (const page of PAGES) writePage(page.slug, renderPage(page, injected[page.slug] || ''));

// Exam Prep — one indexable landing page per exam (WAEC, JAMB, TOEFL…). These target
// high-intent search ("WAEC practice questions", "JAMB prep") and link into the app.
const examRoutes = [];
for (const e of EXAMS) {
  const subjects = e.subjects.join(', ');
  const page = {
    slug: `/exam-prep/${e.id}`,
    product: `${e.name} Prep`,
    title: `${e.name} Practice Questions & Exam Prep — Efiko`,
    description: `Free ${e.name} practice questions and exam prep covering ${subjects}. AI-generated, exam-style multiple-choice questions with instant feedback — online or offline on Efiko.`,
    h1: `${e.name} practice questions & prep`,
    intro: `${e.blurb} Practise for ${e.name} on Efiko with realistic, exam-style multiple-choice questions and instant feedback. Choose a subject, answer, and learn from every question — on low data or offline.`,
    sections: [
      { h2: `Subjects covered`, p: `Practise ${e.name} across ${subjects}.` },
      { h2: `Exam-style practice`, p: `Questions are generated in the ${e.name} style and marked instantly, with the correct answer shown so you understand what you missed.` },
      { h2: `Study anywhere`, p: `Efiko is built for low bandwidth, and practice sets you open can be revised fully offline — ideal for exam season.` }
    ],
    faqs: [
      { q: `Is ${e.name} practice on Efiko free?`, a: `Yes — signed-in learners get a daily allowance of free credits to generate ${e.name} practice questions, and anything you open can be revised offline.` },
      { q: `Are the questions like the real ${e.name}?`, a: `Yes — questions are generated in the real ${e.name} style and subjects, as multiple-choice with worked feedback.` },
      { q: `Which ${e.name} subjects can I practise?`, a: `${subjects}.` }
    ],
    schema: 'course', related: ['/exam-prep', '/courses', '/ai']
  };
  writePage(page.slug, renderPage(page));
  examRoutes.push(page.slug);
}

// Creator/org Exam Prep packs — one indexable page per published pack (breakout SEO per pack).
// Best-effort: skipped silently if the gateway is unreachable or none are published.
const prepRoutes = [];
if (!process.env.SEO_SKIP_PUBLISHED) {
  const preps = await fetchPublishedPreps(gatewayUrl, Number(process.env.SEO_FETCH_TIMEOUT_MS) || 30000);
  for (const p of preps) {
    const label = [p.exam, p.subject].filter(Boolean).join(' ') || 'exam';
    const by = p.ownerName ? ` by ${p.ownerName}` : '';
    const priced = Number(p.price) > 0;
    const page = {
      slug: `/exam-prep/p/${p.id}`,
      product: p.title,
      title: `${p.title} — ${label} practice${by} · Efiko`,
      description: (p.description || `${p.questionCount} ${label} practice questions${by} on Efiko — exam-style multiple-choice with instant feedback, online or offline.`).slice(0, 180),
      h1: p.title,
      intro: `${p.description || `${label} practice${by}.`} ${p.questionCount} exam-style multiple-choice question${p.questionCount === 1 ? '' : 's'} with instant feedback on Efiko — practise online or offline.`,
      sections: [
        { h2: 'What you get', p: `${p.questionCount} ${label} practice question${p.questionCount === 1 ? '' : 's'}, each marked instantly with the correct answer shown so you learn from every one.` },
        { h2: 'Practise anywhere', p: `Efiko is built for low bandwidth, and this pack can be revised fully offline once opened — ideal for exam season.` },
        { h2: priced ? 'Unlock this pack' : 'Start practising', p: priced ? `This pack is available for ${SYMBOL_SEO[p.currency] || ''}${Number(p.price).toLocaleString()} in the Efiko marketplace. Once unlocked it is yours to revise offline.` : `Open Efiko and start this pack free.` }
      ],
      faqs: [
        { q: `Who made ${p.title}?`, a: `${p.ownerName || 'An Efiko creator'} published this pack on Efiko.` },
        { q: `How many questions are in ${p.title}?`, a: `${p.questionCount} exam-style multiple-choice question${p.questionCount === 1 ? '' : 's'}.` }
      ],
      schema: 'course', related: ['/exam-prep', '/courses', '/ai']
    };
    writePage(page.slug, renderPage(page));
    prepRoutes.push(page.slug);
  }
  if (prepRoutes.length) console.log(`SEO: ${prepRoutes.length} creator exam-prep page(s) from ${gatewayUrl}`);
}

// Creator / organisation storefronts — one indexable page per creator (their own mini-site,
// listing all their courses + exam preps and linking into the app at ?creator=<id>).
const storefrontRoutes = [];
if (!process.env.SEO_SKIP_PUBLISHED) {
  const stores = await fetchStorefronts(gatewayUrl, Number(process.env.SEO_FETCH_TIMEOUT_MS) || 30000);
  for (const s of stores) {
    const items = [...(s.courseItems || []), ...(s.prepItems || [])];
    if (!items.length) continue;
    const kindWord = s.type === 'org' ? 'institution' : 'creator';
    const titles = items.map((i) => i.title).slice(0, 8).join(', ');
    const appLink = `/?creator=${encodeURIComponent(s.ownerId)}`;
    const page = {
      slug: `/creator/${s.handle}`,
      product: s.name,
      title: `${s.name} — courses & exam prep on Efiko`,
      description: `${s.name} publishes ${s.courses} course${s.courses === 1 ? '' : 's'} and ${s.preps} exam-prep pack${s.preps === 1 ? '' : 's'} on Efiko: ${titles}. Learn online or offline.`.slice(0, 180),
      h1: s.name,
      intro: `${s.name} is a ${kindWord} on Efiko with ${s.courses} course${s.courses === 1 ? '' : 's'} and ${s.preps} exam-prep pack${s.preps === 1 ? '' : 's'}. Explore everything they've published, and learn online or offline.`,
      sections: [
        ...(s.courseItems?.length ? [{ h2: 'Courses', p: s.courseItems.map((c) => c.title).join(' · ') }] : []),
        ...(s.prepItems?.length ? [{ h2: 'Exam prep', p: s.prepItems.map((p) => `${p.title}${p.exam ? ` (${p.exam})` : ''}`).join(' · ') }] : []),
        { h2: `Learn with ${s.name}`, p: `Open ${s.name}'s page on Efiko to start any of their courses or exam-prep packs — on low data or fully offline.` }
      ],
      faqs: [
        { q: `What does ${s.name} offer on Efiko?`, a: `${s.courses} course${s.courses === 1 ? '' : 's'} and ${s.preps} exam-prep pack${s.preps === 1 ? '' : 's'}.` }
      ],
      schema: 'course', related: ['/courses', '/exam-prep', '/ai'],
      heroHref: appLink, heroLabel: `Open ${s.name} on Efiko`
    };
    writePage(page.slug, renderPage(page));
    storefrontRoutes.push(page.slug);
  }
  if (storefrontRoutes.length) console.log(`SEO: ${storefrontRoutes.length} creator storefront page(s) from ${gatewayUrl}`);
}

// FAQ — a crawlable Help page with FAQ schema (learners + creators), linked from the footer.
const faqPage = {
  slug: '/faq',
  product: 'Efiko Help',
  title: 'Efiko FAQ — Help for learners, creators & institutions',
  description: 'Answers to common questions about Efiko: offline learning, certificates, exam prep, pricing, creating and selling courses, payouts, branding and support.',
  h1: 'Efiko — Frequently asked questions',
  intro: 'Everything you need to know about learning on Efiko and creating or selling your own courses and exam prep — online or offline.',
  sections: [
    { h2: 'For learners', p: LEARNER_FAQ.map((f) => f.q).join(' · ') },
    { h2: 'For creators & institutions', p: CREATOR_FAQ.map((f) => f.q).join(' · ') }
  ],
  faqs: [...LEARNER_FAQ, ...CREATOR_FAQ],
  schema: 'webpage', related: ['/courses', '/exam-prep', '/ai']
};
writePage(faqPage.slug, renderPage(faqPage));

// About + Privacy Policy (crawlable static pages, linked from the app footer).
writePage(aboutPath, renderAbout());
writePage(privacyPath, renderPrivacy());
writePage(contactPath, renderContact());

// Academy content pages (guides + definitions).
for (const item of ACADEMY) writePage(`/academy/${item.slug}`, renderAcademyItem(item));
let topicCount = 0;
for (const c of courses) {
  writePage(`/courses/${c.slug}`, renderCourseHub(c));
  for (const t of c.topics) { writePage(`/courses/${c.slug}/${t.slug}`, renderTopicPage(c, t)); topicCount++; }
}

// Homepage: inject crawlable content into the app shell's empty #root (React clears it on
// mount, so users get the app; crawlers/no-JS get a content-rich, internally-linked homepage).
const idxPath = join(dist, 'index.html');
const home = renderHomeContent({ courses, academy: ACADEMY });
const idx = readFileSync(idxPath, 'utf8');
if (idx.includes('<div id="root"></div>')) {
  writeFileSync(idxPath, idx.replace('<div id="root"></div>', `<div id="root">${home}</div>`), 'utf8');
} else {
  console.warn('SEO: could not find empty #root in index.html — homepage content not injected');
}

// Sitemap (products + course content + academy + Originals) + robots.
writeFileSync(join(dist, 'sitemap.xml'), renderSitemap([...contentRoutes(courses), ...academyRoutes(), ...originalRoutes(originals), ...examRoutes, ...prepRoutes, ...storefrontRoutes, faqPage.slug, aboutPath, privacyPath, contactPath]), 'utf8');
writeFileSync(join(dist, 'robots.txt'), renderRobots(), 'utf8');

console.log(`SEO prerender: ${PAGES.length} product pages, ${courses.length} course hubs, ${topicCount} topic pages, ${ACADEMY.length} academy pages, ${originals.length} Original course pages (${ogCount} OG images) + sitemap.xml + robots.txt → dist/`);
