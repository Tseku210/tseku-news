import { SOURCES, TOPICS } from "./sources";
import type { Item } from "./parse";
import type { Edition } from "./index";
import { coverage, important, rank, topPicks, type Personalize, type Ranked } from "./rank";
import type { Mark, SignalStats, StoryRow } from "./db";
import type { Name, Trends } from "./trends";

// Who is looking. Signed in, every story gets like / save / hide buttons and
// opened stories are remembered; marks holds what was done to the stories shown.
export interface View {
  signedIn: boolean;
  marks?: Map<string, Mark>;
  personal?: Personalize; // the reader's own ranking (taste.ts); never set for visitors
  cover?: Record<string, string[]>; // same story at other sources, from the daily run (taste.ts)
  all?: boolean; // ?all: show the stories left out as filler too
  attention?: { name: string; note: string }[]; // sources to look at (health.ts); signed-in, latest edition only
}
const PUBLIC: View = { signedIn: false };

// The nameplate printed at the top of every page.
const MASTHEAD = "The Tseku Daily";

const esc = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

const srcById = new Map(SOURCES.map((s) => [s.id, s]));
const topicLabel = new Map(TOPICS.map((t) => [t.id as string, t.label]));
const shortLabel = (id: string) => (id === "dev" ? "Dev" : topicLabel.get(id) ?? "");

function host(u: string): string {
  try {
    return new URL(u).hostname.replace(/^www\./, "");
  } catch {
    return "";
  }
}

function longDate(d: string): string {
  return new Date(`${d}T00:00:00Z`).toLocaleDateString("en-GB", {
    weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "UTC",
  });
}

function ubTime(iso: string): string {
  return new Date(iso).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Ulaanbaatar" });
}

function shortDate(d: string): string {
  return new Date(`${d}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
}

// Paper grain: a faint noise tile under everything, dark specks on paper and light ones at night.
const grain = (rgb: string, a: number) =>
  `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='180' height='180'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='.85' numOctaves='2' stitchTiles='stitch'/%3E%3CfeColorMatrix values='0 0 0 0 ${rgb} 0 0 0 0 ${rgb} 0 0 0 0 ${rgb} ${a} 0 0 0 0'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23n)'/%3E%3C/svg%3E")`;
const GRAIN_LIGHT = grain("0", 0.05);
const GRAIN_DARK = grain("1", 0.045);

// Newsprint palettes. Topic hues survive only in small places (the tint behind a
// story that has no picture) so the page stays black on paper.
const LIGHT = `--bg:#fbfaf6;--fg:#121212;--ink:#121212;--muted:#555350;--dim:#8a8781;--line:#dcd9d2;--rule:#121212;--chip:#efede7;--tint:#e9e6de;--link:#326891;--red:#c2281f;--grain:${GRAIN_LIGHT};
--ai:#6f4bd8;--dev:#1f62c9;--startups:#c4530f;--tech:#0c7f6c;--mongolia:#bf2e61;--blogs:#957400;--repos:#24292f;--posts:#3d3d3d`;
const DARK = `--bg:#121212;--fg:#e9e6df;--ink:#f1eee8;--muted:#aaa69e;--dim:#77746e;--line:#2d2c2a;--rule:#cfcbc2;--chip:#1e1e1d;--tint:#1c1c1b;--link:#8fb8dc;--red:#ff6a5c;--grain:${GRAIN_DARK};
--ai:#a28bff;--dev:#58a6ff;--startups:#ff8a3d;--tech:#2ec4a6;--mongolia:#ff6b9a;--blogs:#e3b341;--repos:#c9d1d9;--posts:#b9b5ad`;

const SERIF = `"Source Serif 4","Source Serif Pro",Georgia,"Times New Roman",serif`;
const DISPLAY = `"Playfair Display",${SERIF}`;
const BLACKLETTER = `"UnifrakturMaguntia","Old English Text MT",${DISPLAY}`;
const SANS = `"Libre Franklin","Franklin Gothic Medium","Helvetica Neue",Arial,sans-serif`;
// Motion curves for the nameplate ink-in, the only motion on the site.
const EASE_INK = "cubic-bezier(.2,.7,.2,1)";
const EASE_RULE = "cubic-bezier(.6,0,.2,1)";

const CSS = `
:root{${LIGHT}}
@media (prefers-color-scheme: dark){:root:not([data-theme="light"]){${DARK}}}
:root[data-theme="dark"]{${DARK}}
*{box-sizing:border-box}
html{-webkit-text-size-adjust:100%;scroll-padding-top:12px}
body{margin:0;background:var(--grain),var(--bg);color:var(--fg);font:16px/1.5 ${SERIF};-webkit-font-smoothing:antialiased}
a{color:inherit;text-decoration:none}
.wrap{max-width:1200px;margin:0 auto;padding:0 24px 64px}
.t-ai{--c:var(--ai)}.t-dev{--c:var(--dev)}.t-startups{--c:var(--startups)}.t-tech{--c:var(--tech)}.t-mongolia{--c:var(--mongolia)}.t-blogs{--c:var(--blogs)}.t-repos{--c:var(--repos)}.t-posts{--c:var(--posts)}

/* Masthead, as on a broadsheet: a thin tools bar, then the nameplate between two
   boxed "ears", then the folio line (volume and number, date, city) between a thin
   rule and a double rule, then the section links. */
.mast{padding:6px 0 0}
.util{display:flex;align-items:center;justify-content:space-between;gap:12px;min-height:34px}
.util-l{font:500 11px/1.3 ${SANS};letter-spacing:.08em;text-transform:uppercase;color:var(--muted)}
.util-l a:hover{color:var(--fg);text-decoration:underline;text-underline-offset:3px}
.plate{display:grid;grid-template-columns:minmax(0,1fr) auto minmax(0,1fr);align-items:center;gap:20px;padding:4px 0 12px}
.ear{justify-self:start;max-width:220px;padding:7px 10px;border:1px solid var(--rule);font:400 11.5px/1.35 ${SANS};color:var(--muted);text-align:center}
.ear b{display:block;font:700 italic 15px/1.2 ${SERIF};color:var(--ink);margin-bottom:2px}
.ear.r{justify-self:end}
.ear .rt{font-weight:700;color:var(--fg)}
.logo{font:400 76px/1 ${BLACKLETTER};color:var(--ink);text-align:center;white-space:nowrap;padding:0 4px;letter-spacing:.005em}
.small .plate{grid-template-columns:minmax(0,1fr);padding:0 0 8px}
.small .logo{font-size:48px}
.folio{display:grid;grid-template-columns:1fr auto 1fr;gap:12px;align-items:center;padding:6px 0 5px;border-top:1px solid var(--rule);border-bottom:4px double var(--rule);font:600 11px/1.4 ${SANS};letter-spacing:.1em;text-transform:uppercase;color:var(--fg)}
.folio>:last-child{text-align:right}
.folio>:nth-child(2){font:600 13px/1.4 ${SERIF};letter-spacing:.02em;text-transform:none}
.folio a{text-decoration:underline;text-underline-offset:3px}
.mast-right{display:flex;justify-content:flex-end;align-items:center;gap:2px;margin-right:-8px}
.mast-right a{display:grid;place-items:center;width:34px;height:34px;color:var(--muted)}
.mast-right a:hover,.mast-right a[aria-current]{color:var(--fg);background:var(--chip)}
.mast-right a.txt{width:auto;padding:0 10px;font:600 11px/26px ${SANS};text-transform:uppercase;letter-spacing:.08em;border:1px solid var(--line);margin:0 8px 0 8px;height:28px}
.mast-right .theme{appearance:none;border:0;background:transparent;padding:0;cursor:pointer;display:grid;place-items:center;width:34px;height:34px;color:var(--muted)}
.mast-right .theme:hover{color:var(--fg);background:var(--chip)}
.theme .sun{display:none}
:root[data-theme="dark"] .theme .sun{display:block}:root[data-theme="dark"] .theme .moon{display:none}
@media (prefers-color-scheme: dark){:root:not([data-theme="light"]) .theme .sun{display:block}:root:not([data-theme="light"]) .theme .moon{display:none}}
.mast-right svg,.acts svg{width:18px;height:18px;fill:none;stroke:currentColor;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round}
.sections{display:flex;justify-content:center;gap:4px 26px;flex-wrap:wrap;padding:9px 0;border-bottom:1px solid var(--rule);font:600 12.5px/1.4 ${SANS}}
.sections a{color:var(--fg);white-space:nowrap}
.sections a:hover{text-decoration:underline;text-underline-offset:3px}
.sections small{color:var(--dim);font-weight:500;margin-left:5px}

/* Stories */
.kick{font:700 10.5px/1.3 ${SANS};text-transform:uppercase;letter-spacing:.09em;color:var(--fg);margin:0 0 6px}
.kick span{color:var(--muted);font-weight:500}
.story{position:relative}
.story h3,.story h4{margin:0;font-family:${SERIF};font-weight:700;color:var(--ink);overflow-wrap:anywhere;letter-spacing:-.005em;text-wrap:balance}
.story h3 a,.story h4 a{background:linear-gradient(currentColor,currentColor) 0 100%/0 1px no-repeat;-webkit-box-decoration-break:clone;box-decoration-break:clone}
.story h3{font-size:20px;line-height:1.2}
.story h4{font-size:16.5px;line-height:1.25}
.story h3 a::after,.story h4 a::after{content:"";position:absolute;inset:0;z-index:1}
@media (hover:hover){.story:hover h3 a,.story:hover h4 a{background-size:100% 1px}}
.story h3 a:focus-visible,.story h4 a:focus-visible{background-size:100% 1px}
.story p{margin:7px 0 0;font-size:15px;line-height:1.45;color:var(--muted);overflow-wrap:break-word;text-align:left;text-wrap:pretty;-webkit-hyphens:auto;hyphens:auto;display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:4;overflow:hidden}
.meta{font:italic 400 12.5px/1.45 ${SERIF};color:var(--dim);overflow-wrap:anywhere}
.meta a{position:relative;z-index:2;color:var(--muted);text-decoration:underline;text-underline-offset:2px}
.meta .rt{color:var(--muted)}
.foot{margin-top:9px}
.foot .acts{margin:4px 0 -6px -7px}

.pic{position:relative;aspect-ratio:3/2;overflow:hidden;background:color-mix(in srgb,var(--c,var(--dim)) 16%,var(--tint))}
.pic img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;background:var(--tint)}
/* Large pictures are shown whole, at their own shape, so screenshots aren't cut mid-word.
   If the image fails to load it is removed and the hatched panel keeps its 3:2 box. */
.lead .pic:has(img),.pic-top>.pic:has(img){aspect-ratio:auto}
.lead .pic img,.pic-top>.pic img{position:relative;display:block;height:auto;max-height:560px;object-fit:contain}
.ph{position:absolute;inset:0;display:grid;place-items:center;padding:12px;text-align:center;font:italic 600 22px/1.15 ${DISPLAY};color:color-mix(in srgb,var(--c,var(--fg)) 55%,var(--fg));opacity:.55;
  background:repeating-linear-gradient(135deg,transparent 0 7px,color-mix(in srgb,var(--fg) 5%,transparent) 7px 8px)}
figure{margin:0}
figcaption{margin-top:6px;font:400 11px/1.4 ${SANS};color:var(--dim);text-align:right}
.pic-top>.pic{margin-bottom:10px}
.thumb{float:right;width:96px;margin:2px 0 6px 14px;aspect-ratio:1}
.thumb .ph{font-size:12px}

/* Front page: lead package plus two text stories on the left, a picture story and briefs on the right. */
.front{display:grid;grid-template-columns:minmax(0,2.3fr) minmax(0,1fr);margin-top:20px}
.front-main{padding-right:24px;border-right:1px solid var(--line)}
.front-side{padding-left:24px}
.lead{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1.6fr);column-gap:24px;padding-bottom:20px;border-bottom:1px solid var(--line)}
.lead-head{grid-column:1/-1;margin-bottom:14px}
.lead .lead-text{display:flex;flex-direction:column}
.lead h3{font-size:42px;line-height:1.06;letter-spacing:-.02em}
.lead .lead-text>p{display:block;margin-top:0;font-size:16.5px;line-height:1.5;color:var(--fg);text-align:justify}
.lead.no-pic{grid-template-columns:minmax(0,1fr)}
.lead.no-pic h3{font-size:46px;max-width:22ch}
.lead.no-pic .lead-text>p{font-size:18px;max-width:62ch}
/* Drop cap on the opening paragraph of a lead. */
.lead .lead-text>p::first-letter{float:left;font:900 4.1em/.8 ${DISPLAY};margin:.06em .08em -.05em 0;color:var(--ink)}
.jump{display:block;margin-top:10px;font:italic 400 13.5px/1.4 ${SERIF};color:var(--muted)}
.jump a{white-space:nowrap;position:relative;z-index:2;color:var(--fg);text-decoration:underline;text-decoration-thickness:1px;text-underline-offset:3px}
.jump a:hover{text-decoration-thickness:2px}
/* Pull quote: the newest post, set large between heavy rules. */
.pull{position:relative;margin:20px 0 0;padding:16px 0 14px;border-top:3px solid var(--rule);border-bottom:1px solid var(--rule)}
.pull blockquote{margin:0;font:italic 600 22px/1.28 ${DISPLAY};color:var(--ink);text-wrap:pretty;overflow-wrap:break-word}
.pull blockquote::before{content:"\\201C";display:block;height:.5em;margin:-.05em 0 .05em;font:900 64px/1 ${DISPLAY};color:var(--red)}
.pull blockquote a::after{content:"";position:absolute;inset:0}
.pull figcaption{display:flex;align-items:center;gap:8px;margin-top:12px;text-align:left;font:600 11px/1.3 ${SANS};letter-spacing:.08em;text-transform:uppercase;color:var(--fg)}
.pull figcaption img{width:26px;height:26px;border-radius:50%;object-fit:cover}
.pull figcaption span{color:var(--dim);font-weight:500}
.trio{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));padding-top:18px}
.trio>.story{padding:0 18px}
.trio>.story:first-child{padding-left:0}
.trio>.story:last-child{padding-right:0}
.trio>.story+.story{border-left:1px solid var(--line)}
.front-side>.story+.story,.col>.story+.story{margin-top:16px;padding-top:16px;border-top:1px solid var(--line)}
.front-side>.story:first-child h3{font-size:23px}
[lang=mn] p,p[lang=mn]{text-align:left!important}

/* Topic sections */
.sec{margin-top:44px}
.sec-h{display:flex;align-items:baseline;gap:12px;margin:0 0 18px;padding:14px 0 8px;border-bottom:1px solid var(--line);font:900 30px/1.1 ${DISPLAY};letter-spacing:-.01em;color:var(--ink);
  background:linear-gradient(var(--rule),var(--rule)) 0 0/100% 3px no-repeat,linear-gradient(var(--rule),var(--rule)) 0 5px/100% 1px no-repeat}
.sec-h small{font:500 11.5px/1.3 ${SANS};color:var(--dim);letter-spacing:.08em;text-transform:uppercase}
.sec-h .pg{margin-left:auto;font:600 11px/1.3 ${SANS};letter-spacing:.1em;text-transform:uppercase;color:var(--muted)}
.sec-h .pg+a.top{margin-left:0}
.sec-h a.top{margin-left:auto;font:500 12px/1.3 ${SANS};color:var(--dim)}
.sec-h a.top:hover{color:var(--fg)}
.sec-grid{display:grid;grid-template-columns:minmax(0,2.3fr) minmax(0,1fr)}
.sec-main{padding-right:24px;border-right:1px solid var(--line)}
.sec-main:only-child{border-right:0;padding-right:0}
.sec-grid.solo{grid-template-columns:minmax(0,1fr)}
.solo .lead .pic:not(:has(img)){aspect-ratio:21/9}
.sec-main .lead h3{font-size:32px}
.sec-main>.lead:last-child,.front-main>.lead:last-child{border-bottom:0;padding-bottom:0}
.sec-grid>.col{padding-left:24px;display:flex;flex-direction:column;justify-content:space-between}
.sec-grid.flip{grid-template-columns:minmax(0,1fr) minmax(0,2.3fr)}
.sec-grid.flip>.col{order:-1;padding:0 24px 0 0;border-right:1px solid var(--line)}
.sec-grid.flip>.sec-main{padding:0 0 0 24px;border-right:0}
/* A short section runs as plain text columns, with no picture or rail. */
.sec-cols{display:grid;grid-template-columns:repeat(var(--n,3),minmax(0,1fr))}
.sec-cols>.story{padding:0 18px}
.sec-cols>.story:first-child{padding-left:0}
.sec-cols>.story:last-child{padding-right:0}
.sec-cols>.story+.story{border-left:1px solid var(--line)}
.sec-cols .story p{max-width:68ch}
.trio.pair{grid-template-columns:repeat(2,minmax(0,1fr))}
.trio.across{padding-top:0}
.story.big h3{font-size:28px;line-height:1.12;letter-spacing:-.015em}
.story.big p{font-size:16px;-webkit-line-clamp:6}
.story p.ai{display:block;overflow:visible}
.trio+.trio{margin-top:18px;border-top:1px solid var(--line)}
.cols3{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));column-gap:24px;margin-top:6px}

/* Rows: compact stories in lists (more, search, saved) */
.list{display:flex;flex-direction:column}
.list>.row:first-child{border-top:0}
.repos{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));column-gap:32px;margin-top:6px;background:linear-gradient(var(--line),var(--line)) 50% 0/1px 100% no-repeat}
.repo{display:flex;gap:14px;align-items:flex-start;padding:14px 0;border-bottom:1px solid var(--line)}
.repo-n{flex:none;width:30px;font:italic 700 28px/1 ${DISPLAY};color:var(--dim);text-align:right;padding-top:2px}
.repo-body{flex:1;min-width:0}
.repo h4{font:700 17px/1.3 ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;overflow-wrap:anywhere;letter-spacing:-.01em}
.repo h4 a{color:var(--ink);text-decoration:none}
.repo h4 a:hover{text-decoration:underline;text-underline-offset:3px}
.repo-owner{font-weight:400;color:var(--muted)}
.repo p{margin:5px 0 0;font:400 14.5px/1.45 ${SERIF};color:var(--muted);display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2;overflow:hidden}
.repo .foot{display:flex;align-items:center;justify-content:space-between;gap:8px;margin-top:8px}
.repo .foot .acts{margin:-4px -6px -4px 0}
.repo-facts{display:flex;flex-wrap:wrap;gap:4px 16px;font:500 12px/1.4 ${SANS};color:var(--muted)}
.repo-facts .lang{display:inline-flex;align-items:center;gap:6px}
.repo-facts .lang i{width:10px;height:10px;border-radius:50%;display:inline-block}
.repo-facts .stars{font-weight:700;color:var(--fg)}
.posts{display:block;columns:3;column-gap:40px;column-rule:1px solid var(--line);margin-top:6px}
.post{break-inside:avoid;margin:0 0 18px;padding:0 0 14px;border-bottom:1px solid var(--line)}
.post header{display:flex;align-items:center;gap:10px;margin-bottom:10px}
.post .face{position:relative;flex:none;width:38px;height:38px;border-radius:50%;overflow:hidden;display:grid;place-items:center;background:var(--chip);border:1px solid var(--line);font:italic 700 17px/1 ${DISPLAY};color:var(--muted)}
.post .face img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover}
.post .who{flex:1;min-width:0;display:flex;flex-direction:column;line-height:1.2}
.post .who b{font:700 15px/1.25 ${SERIF};color:var(--ink);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.post .who span{font:500 11.5px/1.3 ${SANS};color:var(--dim);letter-spacing:.02em}
.post .net{flex:none;align-self:flex-start;font:600 10.5px/1.6 ${SANS};letter-spacing:.08em;text-transform:uppercase;color:var(--dim)}
.post p{font:400 16px/1.5 ${SERIF};margin:0 0 10px;text-align:left;white-space:pre-line;overflow-wrap:break-word;-webkit-hyphens:auto;hyphens:auto}
.post p a{color:var(--fg);text-decoration:none}
.post p a:hover{text-decoration:underline;text-underline-offset:3px}
.post .pic{aspect-ratio:16/9;margin:0 0 10px;border:1px solid var(--line)}
.post .foot{display:flex;align-items:center;justify-content:space-between;gap:8px}
.post .foot .acts{margin:-4px -6px -4px 0}
.quote{display:block;margin:0 0 12px;padding:10px 12px;border:1px solid var(--line);border-left:3px solid var(--rule);background:var(--tint);color:var(--fg);text-decoration:none}
.quote:hover{border-color:var(--muted);border-left-color:var(--rule)}
.q-who{display:flex;align-items:center;gap:6px;margin-bottom:5px;font:500 11.5px/1.3 ${SANS};color:var(--dim);min-width:0}
.q-who img{width:18px;height:18px;border-radius:50%;object-fit:cover}
.q-who b{font:700 13px/1.3 ${SERIF};color:var(--ink);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.q-who span{white-space:nowrap}
.q-text{display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:6;overflow:hidden;white-space:pre-line;font:400 14.5px/1.45 ${SERIF};color:var(--fg)}
.post .meta a{position:static}
.briefs{columns:3;column-gap:28px;column-rule:1px solid var(--line);margin-top:22px;border-top:1px solid var(--rule)}
.briefs-h{column-span:all;margin:0;padding:8px 0 2px;font:700 11px/1.4 ${SANS};text-transform:uppercase;letter-spacing:.1em;color:var(--muted)}
.briefs-h::before{content:"\\25A0";margin-right:7px;color:var(--fg)}
.brief{break-inside:avoid;padding:12px 0;border-bottom:1px solid var(--line)}
.brief h4{font:600 15.5px/1.3 ${SERIF};display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:3;overflow:hidden}
.brief p{margin:5px 0 0;font:400 13.5px/1.45 ${SERIF};color:var(--muted);text-align:left;text-wrap:pretty;-webkit-hyphens:auto;hyphens:auto;display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2;overflow:hidden}
.brief .foot{margin-top:7px}
.row{display:flex;gap:14px;align-items:flex-start;padding:12px 0;border-top:1px solid var(--line)}
.cols3 .row{border-top:1px solid var(--line)}
.row .row-text{flex:1;min-width:0}
.row h4{font-size:16px}
.row .meta{margin-top:5px}
.row .pic{width:72px;flex:none;aspect-ratio:1}
.row .ph{font-size:11px}

.empty{color:var(--muted);font-style:italic}
.end{margin:44px 0 0;text-align:center;font:600 12px/1 ${SANS};letter-spacing:.3em;color:var(--dim)}
.pager{display:flex;justify-content:space-between;gap:12px;margin-top:16px;padding-top:12px;border-top:3px double var(--rule);font:600 12px/1.4 ${SANS};text-transform:uppercase;letter-spacing:.08em}
.pager a:hover{text-decoration:underline}
footer{margin-top:40px;padding-top:16px;border-top:1px solid var(--line);color:var(--muted);font:400 12.5px/1.6 ${SANS};text-align:center}
footer .logo{display:block;font-size:34px;margin-bottom:8px;color:var(--fg)}
footer a{text-decoration:underline;text-underline-offset:2px}
footer details{margin-top:8px}
footer details summary{cursor:pointer}
.src{columns:3 200px;margin:10px 0 0;padding:0;list-style:none;text-align:left}
.src li{padding:1px 0}
.ok{color:var(--tech)} .err{color:var(--red)}

/* Inner pages */
.intro{padding:26px 0 18px;margin-bottom:8px;border-bottom:1px solid var(--line)}
.intro h1{margin:0;font:700 40px/1.1 ${SERIF};letter-spacing:-.015em;color:var(--ink)}
.intro p{margin:8px 0 0;color:var(--muted);font:400 13.5px/1.5 ${SANS}}
h2{font:700 15px/1.3 ${SANS};margin:36px 0 12px;padding-top:9px;border-top:2px solid var(--rule)}
h2 small{color:var(--dim);font-weight:500;font-size:12px;margin-left:6px;letter-spacing:.04em;text-transform:uppercase}
.simple ol{list-style:none;margin:0;padding:0;columns:2 320px;column-gap:32px}
.simple li{padding:10px 0;border-bottom:1px solid var(--line);break-inside:avoid;font-size:18px}
.simple li a{font-weight:600}
.simple li a:hover{text-decoration:underline}
.simple li span{font:500 11px/1 ${SANS};letter-spacing:.06em;margin-left:6px}

/* Like / save / hide sit on their own line under the source line. With a mouse they
   appear when the story is hovered or focused; a liked or saved mark always shows. */
.acts{position:relative;z-index:2;display:flex;gap:2px;flex:none}
.acts button{appearance:none;border:0;background:transparent;color:var(--dim);width:28px;height:28px;cursor:pointer;display:grid;place-items:center;padding:0}
.acts svg{width:15px;height:15px}
@media (hover:hover){
  .acts button{opacity:0}
  .story:hover .acts button,.story:focus-within .acts button,.acts button[aria-pressed=true]{opacity:1}
}
.acts button:hover{background:var(--chip);color:var(--fg)}
.acts button:focus-visible{outline:2px solid var(--link);outline-offset:1px}
.acts [data-k=like][aria-pressed=true]{color:var(--red)}
.acts [data-k=save][aria-pressed=true]{color:var(--link)}
.acts [aria-pressed=true] svg{fill:currentColor}
.row>.acts{margin:0 -6px 0 0}
.is-read h3 a,.is-read h4 a{color:var(--muted)}
.is-read .pic{opacity:.75}
.undo{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:12px 0;border-top:1px dashed var(--line);color:var(--dim);font:400 13px/1.4 ${SANS}}
.undo button{appearance:none;border:1px solid var(--line);background:transparent;color:var(--fg);font:600 11px/1 ${SANS};text-transform:uppercase;letter-spacing:.08em;padding:7px 12px;cursor:pointer}
.sform{display:flex;gap:0;margin:18px 0 10px;border-bottom:2px solid var(--rule)}
.sform input{flex:1;min-width:0;font:400 22px/1.3 ${SERIF};padding:10px 0;border:0;background:transparent;color:var(--fg)}
.sform input:focus{outline:none}
.sform button,.btn{appearance:none;font:700 11.5px/1 ${SANS};text-transform:uppercase;letter-spacing:.1em;padding:12px 18px;border:0;background:var(--fg);color:var(--bg);cursor:pointer}
.sform button{align-self:center}
.stack{display:flex;flex-direction:column;gap:14px}
.tabs{display:flex;gap:22px;margin:4px 0 6px;border-bottom:1px solid var(--line);font:600 12px/1 ${SANS};text-transform:uppercase;letter-spacing:.08em}
.tabs a{padding:12px 0;color:var(--muted);border-bottom:2px solid transparent;margin-bottom:-1px}
.tabs a[aria-current]{color:var(--fg);border-color:var(--rule)}
.panel{padding:4px 0}
.panel h3{margin:0 0 8px;font-size:16px}
.panel p{margin:0 0 8px;color:var(--muted)}
.login{max-width:380px}
/* Trends: the name of the week beside a table of names set like stock prices, then a small
   chart per section, all in ink. */
.tr-page{margin-top:22px}
.tr-page~section .sec-h{border-top:0}
.tr-page~section .sec-h small{margin-left:0}
.tr-page+section,.tr-page~section{margin-top:44px}
.tr-top{display:grid;grid-template-columns:minmax(0,1.25fr) minmax(0,1fr)}
.tr-top.solo{grid-template-columns:minmax(0,1fr)}
.tr-lead{padding-right:28px;border-right:1px solid var(--line)}
.tr-names{padding-left:28px}
.tr-top.solo .tr-names{padding-left:0}
.tr-lead h2{margin:6px 0 0;padding:0;border:0;font:900 clamp(44px,7vw,84px)/1 ${DISPLAY};letter-spacing:-.025em;color:var(--ink);overflow-wrap:anywhere}
.tr-lead .deck{margin:14px 0 0;padding-bottom:16px;border-bottom:3px double var(--rule);font:italic 400 20px/1.4 ${SERIF};color:var(--muted);text-wrap:balance}
.tr-lead ul{margin:0;padding:0;list-style:none}
.tr-lead li{padding:12px 0;border-bottom:1px solid var(--line);font:600 18px/1.28 ${SERIF};text-wrap:pretty}
.tr-lead li:last-child{border-bottom:0;padding-bottom:0}
.tr-lead a:hover,.tr-quotes a:hover{text-decoration:underline;text-decoration-thickness:1px;text-underline-offset:3px}
.tr-names h2{margin:0;padding:6px 0 7px;border:0;border-top:3px solid var(--rule);border-bottom:1px solid var(--rule);font:700 12px/1.4 ${SANS};letter-spacing:.1em;text-transform:uppercase;text-align:center}
.tr-quotes{width:100%;border-collapse:collapse;font-variant-numeric:tabular-nums lining-nums}
.tr-quotes th,.tr-quotes td{padding:6px 0;border-bottom:1px solid var(--line);text-align:right;font:400 16px/1.35 ${SERIF}}
.tr-quotes thead th{padding:7px 0 5px;border-bottom-color:var(--rule);font:500 10.5px/1.3 ${SANS};letter-spacing:.08em;text-transform:uppercase;color:var(--muted)}
.tr-quotes th:first-child{text-align:left}
.tr-quotes tbody th{font-weight:700}
.tr-quotes td+td{color:var(--muted)}
.tr-quotes td b{color:var(--fg)}
.tr-note{margin:10px 0 0;font:italic 400 13px/1.45 ${SERIF};color:var(--muted)}
.tr-charts{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:26px 36px}
.tr-chart{position:relative;display:flex;flex-direction:column}
.tr-chart:not(:nth-child(4n+1))::before{content:"";position:absolute;inset:0 auto 0 -18px;border-left:1px solid var(--line)}
.tr-chart h3{display:flex;justify-content:space-between;align-items:baseline;gap:8px;margin:0 0 10px;font:700 16px/1.25 ${SERIF}}
.tr-chart h3 b{font:900 24px/1 ${DISPLAY};font-variant-numeric:lining-nums}
.tr-chart .bars{margin-top:auto;display:flex;align-items:flex-end;gap:2px;height:72px;border-bottom:1px solid var(--rule)}
.tr-chart .bars i{flex:1;background:var(--fg)}
.tr-chart figcaption{display:flex;justify-content:space-between;margin-top:5px;font:400 11px/1.4 ${SANS};color:var(--muted)}
.tr-ledger{margin:0;padding:0;list-style:none;columns:2;column-gap:40px;column-rule:1px solid var(--line)}
.tr-ledger li{display:flex;align-items:baseline;gap:8px;padding:5px 0;break-inside:avoid;font:400 17px/1.35 ${SERIF};font-variant-numeric:tabular-nums lining-nums}
.tr-ledger i{flex:1;border-bottom:1px dotted var(--dim)}
.tr-ledger em{width:44px;text-align:right;color:var(--muted)}
@media (max-width:900px){
  .tr-charts{grid-template-columns:repeat(2,minmax(0,1fr))}
  .tr-chart:nth-child(odd)::before{content:none}
  .tr-chart:nth-child(even)::before{content:"";position:absolute;inset:0 auto 0 -18px;border-left:1px solid var(--line)}
}
@media (max-width:700px){
  .tr-top{grid-template-columns:minmax(0,1fr)}
  .tr-lead{padding:0 0 22px;border-right:0}
  .tr-names{padding-left:0}
  .tr-ledger{columns:1}
  .tr-charts{gap:24px 28px}
  .tr-chart:nth-child(even)::before{left:-14px}
}
.login input{width:100%;font:400 18px/1.3 ${SERIF};padding:10px 0;border:0;border-bottom:2px solid var(--rule);background:transparent;color:var(--fg);border-radius:0}
.login input:focus{outline:none}
.note{color:var(--dim);font:400 13px/1.5 ${SANS}}
.err-msg{color:var(--red);font:400 14px/1.4 ${SANS}}

@media (max-width:960px){
  .front,.sec-grid,.sec-grid.flip{grid-template-columns:minmax(0,1fr)}
  .sec-grid.flip>.col{order:0;padding:18px 0 0;border-right:0}
  .sec-grid.flip>.sec-main{padding-left:0}
  .front-main,.sec-main{padding-right:0;border-right:0}
  .front-side,.sec-grid>.col{padding-left:0;margin-top:18px;padding-top:18px;border-top:1px solid var(--line)}
  .front-side{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));column-gap:24px}
  .front-side>.story:first-child{grid-row:span 3}
  .front-side>.story+.story{margin-top:0}
  .front-side>.story:nth-child(2){border-top:0;padding-top:0}
  .cols3{grid-template-columns:repeat(2,minmax(0,1fr))}
  .briefs{columns:2}
  .posts{columns:2}
  .logo{font-size:60px}
  .ear{max-width:150px;font-size:10.5px}
  .ear b{font-size:13.5px}
  .lead h3{font-size:36px}
}
@media (max-width:640px){
  .wrap{padding:0 16px 48px}
  .mast{padding-top:2px}
  .plate{grid-template-columns:minmax(0,1fr);padding:0 0 8px}
  .ear{display:none}
  .logo{font-size:44px}
  .small .logo{font-size:36px}
  .mast-right a.txt{display:none}
  .folio{grid-template-columns:auto 1fr;font-size:10px}
  .folio>:nth-child(2){text-align:right;font-size:12px}
  .folio>:last-child{display:none}
  .sections small{display:none}
  .sections{justify-content:flex-start;flex-wrap:nowrap;overflow-x:auto;scrollbar-width:none;gap:20px;padding:10px 0}
  .sections::-webkit-scrollbar{display:none}
  .lead{grid-template-columns:minmax(0,1fr);gap:12px}
  .lead figure{order:-1;margin:0 -16px}
  .lead figcaption{padding:0 16px}
  .story.lead h3{font-size:30px}
  .lead-head{margin:14px 0 10px}
  .lead.no-pic h3{font-size:32px}
  .lead.no-pic .lead-text>p{font-size:16.5px}
  .lead .lead-text>p{text-align:left;text-wrap:pretty}
  .sec-h{font-size:26px;flex-wrap:wrap;row-gap:2px}
  .pull blockquote{font-size:20px}
  .trio,.trio.pair{grid-template-columns:minmax(0,1fr);padding-top:0}
  .trio>.story{padding:16px 0 0!important;margin-top:16px;border-left:0!important;border-top:1px solid var(--line)}
  .trio>.story:first-child{border-top:0;margin-top:0}
  .trio+.trio{padding-top:16px;margin-top:16px}
  .front-side{display:block}
  .front-side>.story+.story{margin-top:16px;padding-top:16px;border-top:1px solid var(--line)}
  .front-side>.story:first-child h3{font-size:21px}
  .story h3{font-size:19px}
  .cols3,.repos{grid-template-columns:minmax(0,1fr)}
  .briefs{columns:1}
  .sec-cols{grid-template-columns:minmax(0,1fr)}
  .sec-cols>.story{padding:0}
  .sec-cols>.story+.story{border-left:0;margin-top:16px;padding-top:16px;border-top:1px solid var(--line)}
  .posts{columns:1}
  .repos{background:none}
  .intro h1{font-size:32px}
  .thumb{width:84px}
}

/* Motion. The page is otherwise static, like print. The one exception: on the first page
   of a visit the nameplate inks in and the folio rules run out from the centre (class
   printed, set in HEAD_SCRIPT, turns it off for later pages). Skipped with reduced motion. */
@keyframes press{from{opacity:0;filter:blur(7px);transform:scale(1.03)}60%{opacity:1}to{opacity:1;filter:none;transform:none}}
@keyframes run{from{transform:scaleX(0)}to{transform:scaleX(1)}}
@media (prefers-reduced-motion: no-preference){
  :root:not(.printed) .logo{animation:press 1.1s ${EASE_INK} both}
  :root:not(.printed) .folio{position:relative;border-top-color:transparent;border-bottom-color:transparent}
  :root:not(.printed) .folio::before,:root:not(.printed) .folio::after{content:"";position:absolute;left:0;right:0;transform-origin:center;animation:run .9s .15s ${EASE_RULE} both}
  :root:not(.printed) .folio::before{top:-1px;height:1px;background:var(--rule)}
  :root:not(.printed) .folio::after{bottom:-4px;height:4px;background:linear-gradient(var(--rule) 0 1px,transparent 1px 3px,var(--rule) 3px 4px)}
}
`;

const ICON = {
  search: `<svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>`,
  trends: `<svg viewBox="0 0 24 24"><path d="M3 17l6-6 4 4 8-8"/><path d="M15 7h6v6"/></svg>`,
  saved: `<svg viewBox="0 0 24 24"><path d="M6 3h12v18l-6-4.5L6 21z"/></svg>`,
  like: `<svg viewBox="0 0 24 24"><path d="M12 20s-7.5-4.6-9.2-9.3C1.7 7.6 3.8 4.5 7 4.5c2 0 3.4 1.1 5 3 1.6-1.9 3-3 5-3 3.2 0 5.3 3.1 4.2 6.2C19.5 15.4 12 20 12 20z"/></svg>`,
  hide: `<svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6 6 18"/></svg>`,
  moon: `<svg class="moon" viewBox="0 0 24 24"><path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z"/></svg>`,
  sun: `<svg class="sun" viewBox="0 0 24 24"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>`,
};

// Runs in <head> before first paint: applies the saved light/dark choice, and marks every
// page after the first one of a visit as "printed" so the nameplate isn't inked again.
const HEAD_SCRIPT = `<script>try{var r=document.documentElement,t=localStorage.getItem('theme');if(t==='light'||t==='dark')r.dataset.theme=t;if(sessionStorage.getItem('printed'))r.classList.add('printed');else sessionStorage.setItem('printed','1')}catch(e){}</script>`;
// Light/dark switch. The page follows the device until the reader picks one; the
// choice is kept in localStorage and applied in <head> before first paint.
const THEME_SCRIPT = `<script>
(()=>{const b=document.querySelector('.theme');if(!b)return;const r=document.documentElement;
const dark=()=>r.dataset.theme?r.dataset.theme==='dark':matchMedia('(prefers-color-scheme: dark)').matches;
const label=()=>{const l=dark()?'Switch to light mode':'Switch to dark mode';b.title=l;b.setAttribute('aria-label',l);};
const flip=()=>{const t=dark()?'light':'dark';r.dataset.theme=t;try{localStorage.setItem('theme',t)}catch(e){}label();};
label();b.addEventListener('click',()=>{
 flip();});
})();
</script>`;

function tools(view: View, here: string): string {
  const link = (href: string, label: string, icon: string) =>
    `<a href="${href}" title="${label}" aria-label="${label}"${here === href ? ` aria-current="page"` : ""}>${icon}</a>`;
  const theme = `<button type="button" class="theme" title="Switch light or dark" aria-label="Switch light or dark">${ICON.moon}${ICON.sun}</button>`;
  return `<nav class="mast-right">${theme}${link("/search", "Search", ICON.search)}${link("/trends", "Trends", ICON.trends)}${
    view.signedIn ? link("/saved", "Saved and liked", ICON.saved) : `<a class="txt" href="/login">Sign in</a>`
  }</nav>`;
}

// Like / save / hide, plus remembering which stories were opened. Only sent to a signed-in reader.
const SCRIPT = `<script>
(()=>{
const post=(url,kind,on)=>fetch('/api/mark',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({url,kind,on}),credentials:'same-origin'}).then(r=>r.ok).catch(()=>false);
const opened=(box)=>{if(box.classList.contains('is-read'))return;box.classList.add('is-read');
 fetch('/api/mark',{method:'POST',keepalive:true,headers:{'content-type':'application/json'},body:JSON.stringify({url:box.dataset.u,kind:'read',on:true}),credentials:'same-origin'}).catch(()=>{});};
const hide=(box,b)=>{const u=document.createElement('div');
 u.className='undo';u.innerHTML='<span>Hidden.</span><button type="button">Undo</button>';
 box.after(u);box.hidden=true;u.querySelector('button').onclick=async()=>{if(await post(box.dataset.u,'hide',false)){box.hidden=false;b.setAttribute('aria-pressed','false');u.remove();}};};
document.addEventListener('click',async(e)=>{
 const box=e.target.closest('[data-u]');if(!box)return;
 const b=e.target.closest('button[data-k]');
 if(b){e.preventDefault();const k=b.dataset.k,on=b.getAttribute('aria-pressed')!=='true';
  b.setAttribute('aria-pressed',String(on));
  if(!(await post(box.dataset.u,k,on))){b.setAttribute('aria-pressed',String(!on));return;}
  if(k==='hide'&&on)hide(box,b);return;}
 if(e.target.closest('a[href]'))opened(box);
});
document.addEventListener('auxclick',(e)=>{const box=e.target.closest('[data-u]');if(box&&e.button===1&&e.target.closest('a[href]'))opened(box);});
})();
</script>`;

interface PageOpts {
  head?: string;
  sections?: string; // section links under the masthead; defaults to every topic on the front page
  view?: View;
  here?: string;
  ears?: [string, string]; // the boxes either side of the nameplate (front page only)
  folio?: [string, string, string]; // the line under the nameplate: number, date, place
  big?: boolean; // full-size nameplate (front page); inner pages get a smaller one
}

const defaultSections = () => TOPICS.map((t) => `<a href="/#${t.id}">${esc(t.label)}</a>`).join("");

function page(title: string, body: string, o: PageOpts = {}): string {
  const view = o.view ?? PUBLIC;
  const today = new Date(Date.now() + 8 * 3600_000).toISOString().slice(0, 10);
  const folio = o.folio ?? ["news.tseku.dev", esc(longDate(today)), "Ulaanbaatar edition"];
  const ears = o.big && o.ears ? o.ears.map((e, i) => `<div class="ear ${i ? "r" : "l"}">${e}</div>`) : ["", ""];
  return `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)}</title>
<meta name="description" content="A daily brief of technology, AI, software development, startups and Mongolian startup news.">
<meta name="color-scheme" content="light dark">
<link rel="alternate" type="application/rss+xml" title="news.tseku.dev" href="/feed.xml">
<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Libre+Franklin:wght@400;500;600;700&family=Playfair+Display:ital,wght@0,900;1,600&family=UnifrakturMaguntia&family=Source+Serif+4:ital,opsz,wght@0,8..60,400;0,8..60,600;0,8..60,700;1,8..60,400&display=swap" rel="stylesheet">
<link rel="icon" href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 16 16'%3E%3Crect width='16' height='16' rx='2' fill='%23121212'/%3E%3Ctext x='8' y='12.5' font-family='Georgia,serif' font-weight='700' font-size='12' text-anchor='middle' fill='%23fbfaf6'%3ET%3C/text%3E%3C/svg%3E">
${HEAD_SCRIPT}${o.head ?? ""}<style>${CSS}</style></head><body>
<header class="mast${o.big ? "" : " small"}"><div class="wrap" style="padding-bottom:0">
<div class="util"><span class="util-l"><a href="/">Today's paper</a> · <a href="/archive">Archive</a></span>${tools(view, o.here ?? "")}</div>
<div class="plate">${ears[0]}<a class="logo" href="/">${esc(MASTHEAD)}</a>${ears[1]}</div>
<div class="folio">${folio.map((f) => `<span>${f}</span>`).join("")}</div>
<nav class="sections" aria-label="Sections">${o.sections ?? defaultSections()}</nav>
</div></header>
<main class="wrap">
${body}
<footer><a class="logo" href="/" style="text-decoration:none">${esc(MASTHEAD)}</a>Gathered automatically from public feeds every morning at 07:00 Ulaanbaatar time. Stories and images belong to their publishers.<br>
<a href="/archive">archive</a> · <a href="/search">search</a> · <a href="/trends">trends</a> · <a href="/feed.xml">rss</a> · <a href="/api/latest.json">json</a> · ${
    view.signedIn ? `<a href="/saved">saved</a> · <a href="/logout">sign out</a>` : `<a href="/login">sign in</a>`
  } · <a href="https://tseku.dev">tseku.dev</a></footer>
</main>${THEME_SCRIPT}${view.signedIn ? SCRIPT : ""}</body></html>`;
}

function srcName(it: Item): string {
  return srcById.get(it.source)?.name ?? it.source;
}

// A picture, or a hatched panel with the source's name when the story has none.
function pic(it: Ranked, eager = false, cls = ""): string {
  const img = it.image
    ? `<img src="${esc(it.image)}" alt="" ${eager ? `fetchpriority="high"` : `loading="lazy"`} decoding="async" referrerpolicy="no-referrer" onerror="this.remove()">`
    : "";
  return `<div class="pic${cls}"><span class="ph">${esc(srcName(it))}</span>${img}</div>`;
}

// The link's site is left out of the source line when the source name already says it.
const sameAsSource = (it: Item) => {
  const h = host(it.url).toLowerCase();
  return !!h && srcName(it).toLowerCase().includes(h);
};

// "5 min read" or "412 points" leads, in the small caps line under a headline.
function meta(it: Ranked, withHost = true): string {
  const bits: string[] = [];
  if (it.meta) bits.push(`<span class="rt">${esc(it.meta)}</span>`);
  if (withHost && !sameAsSource(it)) bits.push(esc(host(it.url)));
  if (it.also?.length) bits.push(`Also in ${it.also.map((s) => esc(srcById.get(s)?.name ?? s)).join(", ")}`);
  if (it.related?.length) bits.push(`Also covered by ${it.related.map((s) => esc(srcById.get(s)?.name ?? s)).join(", ")}`);
  if (it.discuss && it.discuss !== it.url) bits.push(`<a href="${esc(it.discuss)}" target="_blank" rel="noopener">Discussion</a>`);
  return `<div class="meta">${bits.join(" · ")}</div>`;
}

function acts(it: Item, view: View): string {
  if (!view.signedIn) return "";
  const m = view.marks?.get(it.url);
  const btn = (k: "like" | "save" | "hide", label: string, on = false) =>
    `<button type="button" data-k="${k}" aria-pressed="${on}" title="${label}" aria-label="${label}">${ICON[k === "save" ? "saved" : k]}</button>`;
  return `<div class="acts">${btn("like", "Like", m?.liked)}${btn("save", "Save for later", m?.saved)}${btn("hide", "Hide, not interested")}</div>`;
}

function markAttrs(it: Item & { why?: string }, view: View): { cls: string; data: string } {
  // Mongolian stories are marked as such so the browser hyphenates them as Mongolian, not English.
  const lang = /[\u0400-\u04ff]/.test(it.title) ? ` lang="mn"` : "";
  if (!view.signedIn) return { cls: "", data: lang };
  const m = view.marks?.get(it.url);
  return { cls: m?.read ? " is-read" : "", data: ` data-u="${esc(it.url)}"${lang}${it.why ? ` title="${esc(it.why)}"` : ""}` };
}

const kicker = (it: Ranked, showTopic: boolean) =>
  `<div class="kick">${showTopic ? `${esc(shortLabel(it.topic))} <span>· ${esc(srcName(it))}</span>` : esc(srcName(it))}</div>`;
const headline = (it: Ranked, tag: "h3" | "h4") =>
  `<${tag}><a href="${esc(it.url)}" target="_blank" rel="noopener">${esc(it.title)}</a></${tag}>`;
// AI summaries are short and shown in full; a feed excerpt (the fallback) is clamped.
const summary = (it: Ranked) =>
  it.brief ? `<p class="ai">${esc(it.brief)}</p>` : it.summary ? `<p>${esc(it.summary)}</p>` : "";

// The lead of a page or section: a banner headline across the top, then the summary
// (with a drop cap) beside a large picture, and a jump line, as on a front page:
// where the full story is, and on the front page, where its section starts.
function lead(it: Ranked, showTopic: boolean, view: View, jumpTo?: { id: string; label: string; page: string }): string {
  const m = markAttrs(it, view);
  const fig = it.image ? `<figure>${pic(it, true)}<figcaption>Image: ${esc(srcName(it))}</figcaption></figure>` : "";
  const h = host(it.url);
  const jump = `<span class="jump">${h ? `Full story at <a href="${esc(it.url)}" target="_blank" rel="noopener">${esc(h)}</a>` : ""}${
    jumpTo ? `${h ? ". " : ""}More ${esc(jumpTo.label)}, <a href="#${jumpTo.id}">Section ${jumpTo.page}</a>.` : h ? "." : ""
  }</span>`;
  return `<article class="story lead t-${it.topic}${it.image ? "" : " no-pic"}${m.cls}"${m.data}><div class="lead-head">${kicker(it, showTopic)}${headline(it, "h3")}</div><div class="lead-text">${summary(it)}${jump}
<div class="foot">${meta(it, false)}${acts(it, view)}</div></div>${fig}</article>`;
}

// A column story. pic: "top" shows the picture above the headline, "thumb" a small square
// floated right, "none" keeps it text only. Stories without a picture are always text only.
function story(it: Ranked, o: { pic?: "top" | "thumb" | "none"; showTopic?: boolean; tag?: "h3" | "h4"; big?: boolean }, view: View): string {
  const m = markAttrs(it, view);
  const p = it.image ? (o.pic ?? "none") : "none";
  const picHtml = p === "top" ? pic(it) : p === "thumb" ? pic(it, false, " thumb") : "";
  return `<article class="story t-${it.topic}${p === "top" ? " pic-top" : ""}${o.big ? " big" : ""}${m.cls}"${m.data}>${picHtml}${kicker(it, o.showTopic ?? false)}${headline(it, o.tag ?? "h3")}${summary(it)}
<div class="foot">${meta(it)}${acts(it, view)}</div></article>`;
}

// A compact row: headline and source line, with a small picture on the right when there is one.
function row(it: Ranked, view: View, extra = ""): string {
  const m = markAttrs(it, view);
  return `<div class="row story t-${it.topic}${m.cls}"${m.data}><div class="row-text">${headline(it, "h4")}
<div class="meta">${esc(srcName(it))}${it.meta ? ` · <span class="rt">${esc(it.meta)}</span>` : ""}${sameAsSource(it) ? "" : ` · ${esc(host(it.url))}`}${extra}</div></div>${
    it.image ? pic(it) : ""
  }${acts(it, view)}</div>`;
}

// The rest of a section, after its lead and side column: text-only briefs flowing down
// three ruled columns. Headline, one or two lines of summary, and the source.
function brief(it: Ranked, view: View): string {
  const m = markAttrs(it, view);
  const text = it.brief ?? it.summary;
  return `<article class="brief story t-${it.topic}${m.cls}"${m.data}><div class="brief-text">${headline(it, "h4")}${
    text ? `<p>${esc(text)}</p>` : ""
  }<div class="foot"><div class="meta">${esc(srcName(it))}${it.meta ? ` · <span class="rt">${esc(it.meta)}</span>` : ""}${
    sameAsSource(it) ? "" : ` · ${esc(host(it.url))}`
  }</div>${acts(it, view)}</div></div></article>`;
}

function briefs(list: Ranked[], label: string, view: View): string {
  return list.length
    ? `<div class="briefs"><h3 class="briefs-h">In brief: ${esc(label)}</h3>${list.map((it) => brief(it, view)).join("")}</div>`
    : "";
}

// Stories read back from D1 (search, saved) as rows, with a link to their edition.
function storyRows(rows: StoryRow[], view: View): string {
  return `<div class="list">${rows
    .map((r) =>
      row(
        { title: r.title, url: r.url, summary: r.summary ?? undefined, source: r.source, image: r.image ?? undefined, score: 0, topic: r.topic },
        view,
        ` · <a href="/d/${esc(r.edition)}">${esc(shortDate(r.edition))}</a>`,
      ),
    )
    .join("")}</div>`;
}

// Under a section's lead go two text stories, so the lead's column is about as tall as the
// side column next to it; the side column holds three more and the rest follow as rows underneath.
const PAIR = 2;
const SIDE_ROWS = 3;
const SHORT = 3;

export function renderEdition(ed: Edition, dates: string[], isLatest: boolean, view: View = PUBLIC): string {
  const all = rank(ed.items, Date.parse(ed.generatedAt), view.personal, coverage(ed.items, view.cover)).filter(
    (i) => !view.marks?.get(i.url)?.hidden,
  );
  // Filler stays off the page unless asked for: quick, important news first.
  const { kept, dropped } = important(all);
  const ranked = view.all ? all : kept;
  // Posts from people get their own section at the end and never make the front page.
  const top = topPicks(ranked.filter((i) => i.topic !== "posts" && i.topic !== "repos"), 10);
  const topUrls = new Set(top.map((i) => i.url));

  // Front page: lead with picture and two rows of three stories under it; on the right a
  // picture story and two more. Summaries are shown in full, so the second row is what
  // keeps the left side about as tall as the right.
  const [first, ...others] = top;
  const trio = others.slice(0, 3);
  const side = others.slice(3, 6);
  const trio2 = others.slice(6, 9);
  const sideFirst = side.findIndex((it) => it.image);
  if (sideFirst > 0) side.unshift(...side.splice(sideFirst, 1));
  // Each topic section is a lettered section of the paper, like B and C in print; the front page is A.
  const pages = new Map(
    TOPICS.filter((t) => ranked.some((i) => i.topic === t.id && !topUrls.has(i.url))).map((t, i) => [t.id as string, String.fromCharCode(66 + i)]),
  );
  const firstPage = first && pages.get(first.topic);
  const pull = pullQuote(ranked.filter((i) => i.topic === "posts").sort((a, b) => (b.date ?? "").localeCompare(a.date ?? ""))[0]);
  const front = first
    ? `<section class="front"><div class="front-main">${lead(first, true, view, firstPage ? { id: first.topic, label: first.topic === "dev" ? "software development" : shortLabel(first.topic), page: firstPage } : undefined)}${
        [trio, trio2]
          .filter((r) => r.length)
          .map((r) => `<div class="trio">${r.map((it) => story(it, { showTopic: true }, view)).join("")}</div>`)
          .join("")
      }</div>${
        side.length
          ? `<div class="front-side">${side.map((it, i) => story(it, { pic: i === 0 ? "top" : "none", showTopic: true }, view)).join("")}${pull}</div>`
          : ""
      }</section>`
    : "";

  const topics = TOPICS.map((t) => {
    const list = ranked.filter((i) => i.topic === t.id && !topUrls.has(i.url));
    return { t, list, total: ranked.filter((i) => i.topic === t.id).length };
  });

  const sectionLinks = topics
    .filter((x) => x.list.length)
    .map(({ t, total }) => `<a href="#${t.id}">${esc(t.label)}<small>${total}</small></a>`)
    .join("");

  // Sections with a picture lead alternate which side their rail sits on, as pages do in print.
  let full = 0;
  const sections = topics
    .filter((x) => x.list.length)
    .map(({ t, list, total }) => {
      const pg = `<span class="pg">Section ${pages.get(t.id) ?? ""}</span>`;
      if (t.id === "posts") return postsSection(list, view, pg);
      if (t.id === "repos") return reposSection(list, view, pg);
      const head2 = `<h2 class="sec-h">${esc(t.label)} <small>${total} ${total === 1 ? "story" : "stories"}</small>${pg}<a class="top" href="#">Top ↑</a></h2>`;
      // A short section (three stories or fewer) runs as text columns, the first in larger type.
      if (list.length <= SHORT) {
        return `<section id="${t.id}" class="sec t-${t.id}">${head2}
<div class="sec-cols" style="--n:${list.length}">${list.map((it, i) => story(it, { pic: "none", big: i === 0 && list.length > 1 }, view)).join("")}</div></section>`;
      }
      // Lead with the best story that has a picture, if one is near the top.
      const li = list.slice(0, 3).findIndex((it) => it.image);
      const items = li > 0 ? [list[li], ...list.filter((_, i) => i !== li)] : list;
      const [head, ...rest] = items;
      // No picture to lead with: open with a row of text stories across the main
      // column (the lead in larger type) so it doesn't sit beside empty space.
      if (!head.image && rest.length) {
        const across = [head, ...rest.slice(0, PAIR)];
        const side = rest.slice(PAIR, PAIR + SIDE_ROWS);
        const folded = rest.slice(PAIR + SIDE_ROWS);
        const sideCol = side.length
          ? `<div class="col">${side.map((it, i) => story(it, { pic: i < 2 ? "thumb" : "none", tag: "h4" }, view)).join("")}</div>`
          : "";
        const foldedHtml = folded.length
          ? briefs(folded, t.label, view)
          : "";
        return `<section id="${t.id}" class="sec t-${t.id}"><h2 class="sec-h">${esc(t.label)} <small>${total} ${total === 1 ? "story" : "stories"}</small>${pg}<a class="top" href="#">Top ↑</a></h2>
<div class="sec-grid${sideCol ? "" : " solo"}"><div class="sec-main"><div class="trio across${across.length === 2 ? " pair" : ""}">${across
          .map((it, i) => story(it, { pic: "top", showTopic: false, big: i === 0 }, view))
          .join("")}</div></div>${sideCol}</div>${foldedHtml}</section>`;
      }
      // With only a couple of stories left, keep them all in the side column.
      const pair = rest.length > PAIR ? rest.slice(0, PAIR) : [];
      const shown = rest.slice(pair.length, pair.length + SIDE_ROWS);
      const hidden = rest.slice(pair.length + SIDE_ROWS);
      const col = shown.length
        ? `<div class="col">${shown.map((it, i) => story(it, { pic: i < 2 ? "thumb" : "none", tag: "h4" }, view)).join("")}</div>`
        : "";
      const more = hidden.length
        ? briefs(hidden, t.label, view)
        : "";
      const flip = col && full++ % 2 === 1 ? " flip" : "";
      return `<section id="${t.id}" class="sec t-${t.id}">${head2}
<div class="sec-grid${col ? flip : " solo"}"><div class="sec-main">${lead(head, false, view)}${
        pair.length ? `<div class="trio pair">${pair.map((it) => story(it, {}, view)).join("")}</div>` : ""
      }</div>${col}</div>${more}</section>`;
    })
    .join("");

  const idx = dates.indexOf(ed.date);
  const older = idx >= 0 ? dates[idx + 1] : undefined;
  const newer = idx > 0 ? dates[idx - 1] : undefined;
  const pager = `<div class="pager"><span>${older ? `<a href="/d/${older}">← ${esc(shortDate(older))}</a>` : ""}</span><span>${newer ? `<a href="${idx - 1 === 0 ? "/" : `/d/${newer}`}">${esc(shortDate(newer))} →</a>` : ""}</span></div>`;

  const okSources = SOURCES.filter((s) => ed.report[s.id] && !ed.report[s.id].startsWith("error")).length;
  const srcList = SOURCES.map((s) => {
    const r = ed.report[s.id] ?? "not run";
    const cls = r.startsWith("error") ? "err" : "ok";
    return `<li><span class="${cls}">●</span> ${esc(s.name)} <span style="color:var(--dim)">${esc(r.startsWith("error") ? "unavailable" : r)}</span></li>`;
  }).join("");

  // Folio: volume (years since the first edition in 2026) and issue number (editions so far).
  const vol = roman(Math.max(1, Number(ed.date.slice(0, 4)) - 2025));
  const no = idx >= 0 ? dates.length - idx : dates.length + 1;
  const folio: [string, string, string] = [`Vol. ${vol} · No. ${no}`, esc(longDate(ed.date)), isLatest ? "Ulaanbaatar edition" : `<a href="/">Archive copy · today's paper</a>`];
  const ears: [string, string] = [
    `<b>“All the news that fits.”</b>Gathered at dawn from ${okSources} sources`,
    `<b>${isLatest ? "Morning edition" : "Archive edition"}</b><span class="rt">${ranked.length} stories</span> · printed ${ubTime(ed.generatedAt)} UB`,
  ];
  const here = isLatest ? "/" : `/d/${ed.date}`;
  const filler = dropped
    ? `<p class="empty" style="margin-top:28px">${
        view.all
          ? `Showing every story, including ${dropped} weaker ${dropped === 1 ? "one" : "ones"}. <a href="${here}" style="text-decoration:underline">Important only</a>`
          : `That's today's paper. ${dropped} weaker ${dropped === 1 ? "story was" : "stories were"} left out. <a href="${here}?all" style="text-decoration:underline">Show all</a>`
      }</p>`
    : "";
  const needs = view.attention ?? [];
  const notice = needs.length
    ? `<aside class="empty" role="status" style="margin:0 0 20px;text-align:left"><b>${needs.length} ${needs.length === 1 ? "source needs" : "sources need"} a look:</b><ul class="src">${needs
        .map((n) => `<li><span class="err">●</span> ${esc(n.name)}: ${esc(n.note)}</li>`)
        .join("")}</ul></aside>`
    : "";
  const body = `${notice}${front}${sections || (top.length ? "" : `<p class="empty" style="margin-top:24px">Nothing new today.</p>`)}<div class="end" aria-hidden="true">— 30 —</div>${filler}${pager}
<footer style="border:0;margin-top:20px;padding-top:0"><details${needs.length ? " open" : ""}><summary>${okSources}/${SOURCES.length} sources worked today</summary><ul class="src">${srcList}</ul></details></footer>`;
  return page(`news.tseku.dev · ${ed.date}`, body, { sections: sectionLinks, view, here: isLatest ? "/" : "", folio, ears, big: true });
}

// The newest post, set as a pull quote at the foot of the front page's right column.
// It is a quotation from the Posts section, which still lists it.
function pullQuote(it?: Ranked): string {
  if (!it) return "";
  const text = it.title.length > 180 ? `${it.title.slice(0, 177).replace(/\s+\S*$/, "")}…` : it.title;
  const face = it.avatar ? `<img src="${esc(it.avatar)}" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer" onerror="this.remove()">` : "";
  return `<figure class="pull"><blockquote><a href="${esc(it.url)}" target="_blank" rel="noopener">${esc(text)}</a></blockquote><figcaption>${face}${esc(it.by ?? srcName(it))} <span>${esc(it.meta ?? "")}</span></figcaption></figure>`;
}

function roman(n: number): string {
  const r: [number, string][] = [[10, "X"], [9, "IX"], [5, "V"], [4, "IV"], [1, "I"]];
  let out = "";
  for (const [v, s] of r) while (n >= v) { out += s; n -= v; }
  return out;
}

// Posts as short notes in three columns, newest first, all shown: who, the post, when.

function postAgo(iso?: string): string {
  if (!iso) return "";
  const h = Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 3600_000));
  return h < 1 ? "just now" : h < 24 ? `${h}h ago` : `${Math.round(h / 24)}d ago`;
}

// The post a post quotes, in a smaller box underneath, linking to the original.
function quoteBox(it: Item): string {
  const q = it.quote;
  if (!q) return "";
  const face = q.avatar ? `<img src="${esc(q.avatar)}" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer" onerror="this.remove()">` : "";
  return `<a class="quote" href="${esc(q.url)}" target="_blank" rel="noopener"><span class="q-who">${face}<b>${esc(q.by)}</b> <span>@${esc(q.handle)}${
    q.date ? ` · ${esc(postAgo(q.date))}` : ""
  }</span></span><span class="q-text">${esc(q.text)}</span></a>`;
}

function post(it: Ranked, view: View): string {
  const m = markAttrs(it, view);
  const on = /bsky\.app/.test(it.url) ? "Bluesky" : "X";
  const name = it.by ?? srcName(it);
  const face = `<span class="face" aria-hidden="true">${esc([...name][0]?.toUpperCase() ?? "?")}${
    it.avatar ? `<img src="${esc(it.avatar)}" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer" onerror="this.remove()">` : ""
  }</span>`;
  return `<article class="post story${m.cls}"${m.data}><header>${face}<div class="who"><b>${esc(name)}</b><span>${esc(it.meta ?? "")}</span></div><span class="net">${on === "X" ? "𝕏" : "Bluesky"}</span></header>
<p><a href="${esc(it.url)}" target="_blank" rel="noopener">${esc(it.title)}</a></p>${it.image ? pic(it) : ""}${quoteBox(it)}
<div class="foot"><div class="meta">${esc(postAgo(it.date))}${it.date ? " · " : ""}<a href="${esc(it.url)}" target="_blank" rel="noopener">view on ${on} ↗</a></div>${acts(it, view)}</div></article>`;
}

// Trending repositories as a numbered list of small cards, most stars gained today first:
// owner / name, the description, the language with its colour, and today's stars.
const LANG_COLOR: Record<string, string> = {
  TypeScript: "#3178c6", JavaScript: "#f1e05a", Python: "#3572a5", Rust: "#dea584", Go: "#00add8", Zig: "#ec915c",
  Java: "#b07219", Kotlin: "#a97bff", Swift: "#f05138", "C++": "#f34b7d", C: "#555555", "C#": "#178600", Ruby: "#701516",
  PHP: "#4f5d95", Shell: "#89e051", Dart: "#00b4ab", "Jupyter Notebook": "#da5b0b", HTML: "#e34c26", CSS: "#663399",
  Lua: "#000080", Elixir: "#6e4a7e", Haskell: "#5e5086", Scala: "#c22d40", Vue: "#41b883", Svelte: "#ff3e00", MDX: "#fcb32c",
};

function repoFacts(it: Item): { stars: number; starsText: string; lang: string } {
  const m = /★\s*([\d,]+)\s*([^·]*)/.exec(it.meta ?? "");
  const lang = (it.meta ?? "").split(" · ").find((p) => !p.startsWith("★"))?.trim() ?? "";
  return { stars: m ? Number(m[1].replace(/,/g, "")) : 0, starsText: m ? `${m[1]} ${m[2].trim()}` : "", lang };
}

function repoCard(it: Ranked, n: number, view: View): string {
  const m = markAttrs(it, view);
  const f = repoFacts(it);
  const [owner, name] = it.title.split(" / ");
  const color = LANG_COLOR[f.lang];
  return `<article class="repo story${m.cls}"${m.data}><span class="repo-n">${n}</span><div class="repo-body"><h4><a href="${esc(it.url)}" target="_blank" rel="noopener">${
    name ? `<span class="repo-owner">${esc(owner)} /</span> ${esc(name)}` : esc(it.title)
  }</a></h4>${it.summary ? `<p>${esc(it.summary)}</p>` : ""}<div class="foot"><div class="repo-facts">${
    f.lang ? `<span class="lang"><i style="background:${color ?? "var(--dim)"}"></i>${esc(f.lang)}</span>` : ""
  }${f.starsText ? `<span class="stars">★ ${esc(f.starsText)}</span>` : ""}</div>${acts(it, view)}</div></div></article>`;
}

function reposSection(list: Ranked[], view: View, pg = ""): string {
  const repos = [...list].sort((a, b) => repoFacts(b).stars - repoFacts(a).stars);
  return `<section id="repos" class="sec t-repos"><h2 class="sec-h">Trending repos <small>github.com/trending</small>${pg}<a class="top" href="#">Top ↑</a></h2>
<div class="repos">${repos.map((it, i) => repoCard(it, i + 1, view)).join("")}</div></section>`;
}

function postsSection(list: Ranked[], view: View, pg = ""): string {
  const posts = [...list].sort((a, b) => (b.date ?? "").localeCompare(a.date ?? ""));
  return `<section id="posts" class="sec t-posts"><h2 class="sec-h">Posts${pg}<a class="top" href="#">Top ↑</a></h2>
<div class="posts">${posts.map((it) => post(it, view)).join("")}</div></section>`;
}

export function renderArchive(dates: string[], view: View = PUBLIC): string {
  const list = dates.length
    ? `<ol>${dates.map((d) => `<li><a href="/d/${d}">${esc(longDate(d))}</a> <span style="color:var(--dim)">${d}</span></li>`).join("")}</ol>`
    : `<p class="empty">No editions yet.</p>`;
  return page("news.tseku.dev · archive", `<div class="intro"><h1>Archive</h1><p>Every edition since the first one.</p></div><div class="simple">${list}</div>`, { view });
}

export function renderBuilding(): string {
  return page(
    "news.tseku.dev · building",
    `<div class="intro"><h1>Building the first edition</h1>
<p>This page reloads itself while it gathers today's stories. It usually takes under a minute.</p></div>`,
    { head: `<meta http-equiv="refresh" content="5">` },
  );
}

export function renderNotFound(): string {
  return page("news.tseku.dev · not found", `<div class="intro"><h1>Not found</h1><p>No edition here. <a href="/" style="text-decoration:underline">Go to today's paper.</a></p></div>`);
}
export function renderFeed(ed: Edition | null, origin: string): string {
  const items = (ed?.items ?? [])
    .map((it) => {
      const src = srcById.get(it.source);
      return `<item><title>${esc(it.title)}</title><link>${esc(it.url)}</link><guid isPermaLink="false">${esc(it.url)}</guid>${
        it.date ? `<pubDate>${new Date(it.date).toUTCString()}</pubDate>` : ""
      }<category>${esc(src?.topic ?? "tech")}</category><description>${esc([src?.name, it.brief ?? it.summary].filter(Boolean).join(" — "))}</description></item>`;
    })
    .join("");
  return `<?xml version="1.0" encoding="UTF-8"?><rss version="2.0"><channel><title>news.tseku.dev</title><link>${esc(origin)}/</link><description>Daily brief: technology, AI, software development, startups and Mongolia.</description>${
    ed ? `<lastBuildDate>${new Date(ed.generatedAt).toUTCString()}</lastBuildDate>` : ""
  }${items}</channel></rss>`;
}

export function renderSearch(q: string, rows: StoryRow[], view: View): string {
  const form = `<form class="sform" action="/search" method="get" role="search"><input type="search" name="q" value="${esc(q)}" placeholder="Search every edition" aria-label="Search" autofocus><button>Search</button></form>`;
  const results = !q
    ? `<p class="note">Searches titles and summaries of every story since the archive began. Try a company, a product or a word in Mongolian.</p>`
    : rows.length
      ? `<p class="note">${rows.length}${rows.length >= 60 ? "+" : ""} stories</p>${storyRows(rows, view)}`
      : `<p class="empty">Nothing found for “${esc(q)}”.</p>`;
  return page(q ? `${q} · search` : "news.tseku.dev · search", `<div class="intro"><h1>Search</h1></div>${form}${results}`, { view, here: "/search" });
}

export function renderTrends(tr: Trends, reads: { topic: string; n: number }[] | null, view: View): string {
  const [from, to] = [tr.days[0], tr.days[tr.days.length - 1]].map((d) => esc(shortDate(d)));
  const find = (name: string) => `/search?q=${encodeURIComponent(name)}`;
  const usual = (n: Name) => Math.round(n.before);
  const past = tr.weeks === 1 ? "the week before" : "an average week";
  const change = (n: Name) => {
    const d = n.week - usual(n);
    return d > 0 ? `<b>▲ ${d}</b>` : d < 0 ? `▼ ${-d}` : `<span aria-label="no change">–</span>`;
  };

  const leadBox = tr.lead
    ? `<article class="tr-lead"><div class="kick">Name of the week</div>
<h2><a href="${find(tr.lead.name)}">${esc(tr.lead.name)}</a></h2>
<p class="deck">In ${tr.lead.week} headlines this week, against ${usual(tr.lead)} in ${past}.</p>
<ul>${tr.lead.latest.map((s) => `<li><a href="${esc(s.url)}" target="_blank" rel="noopener">${esc(s.title)}</a></li>`).join("")}</ul></article>`
    : "";
  const quotes = tr.names.length
    ? `<table class="tr-quotes"><thead><tr><th scope="col">Name</th><th scope="col">This week</th>${
        tr.weeks ? `<th scope="col">${tr.weeks === 1 ? "Last" : "Usual"}</th><th scope="col">Change</th>` : ""
      }</tr></thead><tbody>${tr.names
        .map(
          (n) =>
            `<tr><th scope="row"><a href="${find(n.name)}">${esc(n.name)}</a></th><td>${n.week}</td>${tr.weeks ? `<td>${usual(n)}</td><td>${change(n)}</td>` : ""}</tr>`,
        )
        .join("")}</tbody></table><p class="tr-note">Headlines that carry the name, counted when at least two sources ran it. Posts and repos are left out.</p>`
    : `<p class="tr-note">No name has been in enough headlines this week.</p>`;

  const max = Math.max(1, ...tr.perTopic.flatMap((p) => p.counts));
  const charts = tr.perTopic
    .map(
      (p) =>
        `<figure class="tr-chart"><h3>${esc(p.label)}<b>${p.total}</b></h3><div class="bars" role="img" aria-label="${esc(p.label)}: ${p.counts.join(", ")} stories per day">${p.counts
          .map((n, i) => `<i style="height:${n ? Math.max(4, Math.round((n / max) * 100)) : 0}%" title="${esc(shortDate(tr.days[i]))}: ${n}"></i>`)
          .join("")}</div><figcaption><span>${from}</span><span>${to}</span></figcaption></figure>`,
    )
    .join("");

  const total = reads?.reduce((a, r) => a + r.n, 0) ?? 0;
  const mine =
    view.signedIn && reads
      ? `<section><h2 class="sec-h">What you opened<small>Last 30 days</small></h2>${
          total
            ? `<ol class="tr-ledger">${reads
                .map(
                  (r) =>
                    `<li><span>${esc(topicLabel.get(r.topic) ?? r.topic)}</span><i></i><b>${r.n}</b><em>${Math.round((r.n / total) * 100)}%</em></li>`,
                )
                .join("")}</ol>`
            : `<p class="tr-note">Nothing yet. Stories you open, like or save show up here.</p>`
        }</section>`
      : "";
  const body = `<section class="tr-page"><h1 class="sec-h">Trends<small>Week ending ${to}</small></h1>
<div class="tr-top${leadBox ? "" : " solo"}">${leadBox}<div class="tr-names"><h2>Names in the news</h2>${quotes}</div></div></section>
<section><h2 class="sec-h">Stories by section<small>Per day, last 14 days</small></h2><div class="tr-charts">${charts}</div></section>
${mine}`;
  return page("news.tseku.dev · trends", body, { view, here: "/trends" });
}

export interface TasteView {
  likes: string[];
  hides: string[];
  words: string[];
  signals: number;
}

// What the personal ranking has learned, so it isn't a black box.
function tastePanel(t: TasteView | null): string {
  if (!t) return "";
  const line = (label: string, xs: string[]) => (xs.length ? `<p style="margin:4px 0"><b>${label}</b> ${xs.map(esc).join(", ")}</p>` : "");
  const learned = line("More from", t.likes) + line("Less from", t.hides) + line("Stories about", t.words);
  const note = t.signals < 20
    ? "Still learning: your likes, saves and hides only nudge the order until there are about 20 of them."
    : "Your front page and sections are ordered with this. Visitors see the default order.";
  return `<section><h2>Your ranking</h2><div class="panel">${learned || `<p style="margin:4px 0">Nothing clear yet.</p>`}<p style="margin:8px 0 0;color:var(--dim)">${note} Hover a story to see why it moved.</p></div></section>`;
}

export function renderSaved(tab: "saved" | "liked", rows: StoryRow[], stats: SignalStats, view: View, taste: TasteView | null = null): string {
  const tabs = `<nav class="tabs"><a href="/saved"${tab === "saved" ? ` aria-current="page"` : ""}>Saved</a><a href="/saved?tab=liked"${tab === "liked" ? ` aria-current="page"` : ""}>Liked</a></nav>`;
  const list = rows.length
    ? storyRows(rows, view)
    : `<p class="empty">${tab === "saved" ? "Nothing saved yet. Use the bookmark on any story." : "Nothing liked yet. Use the heart on any story."}</p>`;
  const since = stats.first ? ` since ${esc(shortDate(new Date(stats.first + 8 * 3600_000).toISOString().slice(0, 10)))}` : "";
  const body = `<div class="intro"><h1>Saved</h1><p>${stats.reads} opened · ${stats.likes} liked · ${stats.saves} saved · ${stats.hides} hidden${since}</p></div>
${tabs}${list}${tastePanel(taste)}`;
  return page("news.tseku.dev · saved", body, { view, here: "/saved" });
}

export function renderLogin(error: boolean, configured: boolean): string {
  const body = `<div class="intro"><h1>Sign in</h1><p>Signing in turns on like, save and hide, and remembers which stories you open.</p></div>
${configured ? `<form class="login stack" method="post" action="/login" style="margin-top:20px"><input type="password" name="token" placeholder="Passphrase" aria-label="Passphrase" autocomplete="current-password" autofocus required>${
    error ? `<p class="err-msg" style="margin:0">That passphrase didn't match.</p>` : ""
  }<button class="btn" style="align-self:flex-start">Sign in</button></form>` : `<p class="empty">Sign-in is off until the <code>ADMIN_TOKEN</code> secret is set.</p>`}`;
  return page("news.tseku.dev · sign in", body);
}
