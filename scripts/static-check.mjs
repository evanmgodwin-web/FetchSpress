#!/usr/bin/env node
// Static checks for the SQL migrations. This does NOT execute SQL; it catches structural mistakes
// (missing RLS, missing policies, unbalanced quoting/parentheses, bad ordering) without a database.
import { readdirSync, readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const dir = join(root, 'supabase', 'migrations');
const files = readdirSync(dir).filter((f) => f.endsWith('.sql')).sort();
const failures = [];
const passes = [];
const check = (ok, msg) => (ok ? passes : failures).push(msg);

// 1. file naming / ordering
const stamps = files.map((f) => f.split('_')[0]);
check(files.length > 0 && stamps.every((s) => /^\d{14}$/.test(s)), 'migration files have 14-digit timestamps');
check(new Set(stamps).size === stamps.length, 'migration timestamps are unique');

// 2. lexical sanity per file: strip comments/strings/dollar bodies, then balance parentheses
function strip(sql) {
  let out = '', i = 0;
  while (i < sql.length) {
    const two = sql.slice(i, i + 2);
    if (two === '--') { while (i < sql.length && sql[i] !== '\n') i++; continue; }
    if (two === '/*') { const e = sql.indexOf('*/', i + 2); if (e < 0) return { err: 'unterminated /* comment' }; i = e + 2; continue; }
    if (sql[i] === "'") {
      i++;
      for (;;) {
        if (i >= sql.length) return { err: 'unterminated string' };
        if (sql[i] === "'" && sql[i + 1] === "'") { i += 2; continue; }
        if (sql[i] === "'") { i++; break; }
        i++;
      }
      out += "''"; continue;
    }
    const m = /^\$([A-Za-z_]*)\$/.exec(sql.slice(i));
    if (m) {
      const tag = m[0];
      const e = sql.indexOf(tag, i + tag.length);
      if (e < 0) return { err: `unterminated dollar quote ${tag}` };
      out += '$$'; i = e + tag.length; continue;
    }
    out += sql[i++];
  }
  return { text: out };
}
const stripped = {};
for (const f of files) {
  const raw = readFileSync(join(dir, f), 'utf8');
  const r = strip(raw);
  if (r.err) { check(false, `${f}: ${r.err}`); continue; }
  let depth = 0, bad = false;
  for (const c of r.text) { if (c === '(') depth++; if (c === ')') { depth--; if (depth < 0) bad = true; } }
  check(!bad && depth === 0, `${f}: parentheses balanced`);
  check(/;\s*$/.test(r.text.trim()), `${f}: ends with a statement terminator`);
  stripped[f] = r.text;
}
const all = Object.values(stripped).join('\n');
const allRaw = files.map((f) => readFileSync(join(dir, f), 'utf8')).join('\n');

// 3. every public table: RLS enabled
const tables = [...all.matchAll(/create table public\.(\w+)/g)].map((m) => m[1]);
check(tables.length >= 13, `found ${tables.length} public tables`);
for (const t of tables) check(new RegExp(`alter table public\\.${t}\\s+enable row level security`).test(all), `RLS enabled on public.${t}`);

// 4. business tables: workspace_id, (workspace_id,id) uniqueness, policies scoped to membership
const body = (t) => { const m = new RegExp(`create table public\\.${t}\\s*\\(([\\s\\S]*?)\\n\\);`).exec(allRaw); return m ? m[1] : ''; };
// Feature switches (decision 292) belong to the app, not to a workspace, and clients reach them only through functions.
const appTables = new Set(['platform_admins', 'feature_flags', 'workspace_features']);
const noPolicyOk = new Set(['order_counters', 'inventory_counters', 'capture_links', ...appTables]);
for (const t of tables) {
  if (t === 'workspaces') continue;
  if (appTables.has(t)) { check(new RegExp(`revoke all on [^;]*public\\.${t}\\b[^;]*from anon, authenticated`).test(all), `public.${t} is closed to clients`); continue; }
  const b = body(t);
  check(/workspace_id\s+uuid\s+(not null|primary key)/.test(b), `public.${t} has workspace_id uuid not null (or as primary key)`);
  if (['workspace_members', 'order_counters', 'inventory_counters', 'capture_links', 'shopify_connections', 'shopify_ignored', 'working_capital_settings'].includes(t)) continue;
  check(/unique \(workspace_id, id\)/.test(b), `public.${t} has UNIQUE (workspace_id, id) for composite FKs`);
}
for (const t of tables) {
  const policies = [...allRaw.matchAll(new RegExp(`create policy \\w+ on public\\.${t}\\b([\\s\\S]*?);`, 'g'))].map((m) => m[1]);
  if (noPolicyOk.has(t)) { check(policies.length === 0, `public.${t} has no client policies (server-only)`); continue; }
  check(policies.length > 0, `public.${t} has at least one policy`);
  for (const p of policies) {
    if (/as restrictive/i.test(p)) continue; // a restrictive policy can only take rows away from what the member policies allow (decision 294)
    const scoped = /member_workspace_ids\(\)|owner_workspace_ids\(\)/.test(p);
    check(scoped, `public.${t}: every policy is scoped to member/owner workspace ids`);
  }
  check(!policies.some((p) => /\bto\s+(public|anon)\b/i.test(p)), `public.${t}: no policy grants access to anon/public`);
}

// 5. storage policy is membership + files-row based; helper functions are locked down
check(/create policy "[^"]+" on storage\.objects[\s\S]*?public\.files[\s\S]*?member_workspace_ids/.test(allRaw), 'storage.objects read policy requires a files row in a member workspace');
check(!/create policy[^;]*on storage\.objects[^;]*for\s+(update|all)/i.test(allRaw), 'no client update/all policies on storage.objects');
// Decision 144: the one thing a client may delete from storage is an order document of its own workspace.
const storageDeletes = allRaw.match(/create policy[^;]*on storage\.objects\s+for\s+delete[\s\S]*?;/gi) ?? [];
check(storageDeletes.every((q) => /to authenticated/i.test(q) && /bucket_id = 'workspace-files'/.test(q) && /purpose = 'order_document'/.test(q) && /member_workspace_ids/.test(q)),
  'the only client delete policy on storage.objects is for order documents in a member workspace');
const storageInserts = allRaw.match(/create policy[^;]*on storage\.objects\s+for\s+insert[\s\S]*?;/gi) ?? [];
const memberInserts = storageInserts.filter((q) => /to authenticated/i.test(q));
const anonInserts = storageInserts.filter((q) => /to anon/i.test(q));
check(memberInserts.length + anonInserts.length === storageInserts.length, 'every storage insert policy is for signed-in members or for a capture link (nothing else)');
check(memberInserts.every((q) => /bucket_id = 'workspace-files'/.test(q) && /member_workspace_ids/.test(q)), 'storage insert policies for members cover the workspace-files bucket and their own workspace folder only');
check(anonInserts.every((q) => /bucket_id = 'workspace-files'/.test(q) && /public\.capture_path_ok\(name\)/.test(q)), 'the only anonymous storage insert is gated by a live capture link (capture_path_ok)');
check(/insert into storage\.buckets[\s\S]*?false/.test(allRaw), 'storage bucket is created private');
for (const fn of ['member_workspace_ids', 'owner_workspace_ids']) {
  const re = new RegExp(`create function private\\.${fn}\\(\\)[\\s\\S]*?security definer set search_path = ''`);
  check(re.test(allRaw), `private.${fn} is SECURITY DEFINER with an empty search_path`);
}
const definers = [...allRaw.matchAll(/create function (private\.\w+)\([^)]*\)[\s\S]*?(?=\n\$\$;|\nend \$\$;|\$\$;)/g)];
const definerNoPath = definers.filter((m) => /security definer/.test(m[0]) && !/set search_path = ''/.test(m[0])).map((m) => m[1]);
check(definerNoPath.length === 0, `all SECURITY DEFINER functions pin search_path${definerNoPath.length ? ' (missing: ' + definerNoPath.join(', ') + ')' : ''}`);
check(/revoke all on all tables in schema public from anon, authenticated/.test(all), 'privileges are revoked from anon/authenticated before explicit grants');
const anonGrants = (all.match(/grant[^;]*\bto\b[^;]*\banon\b/gi) ?? []).filter((g) => !/^grant execute on function public\.capture_\w+\(/i.test(g.trim()));
check(anonGrants.length === 0, 'nothing is granted to anon except the capture-link functions');
check(/revoke all on public\.capture_links from anon, authenticated/.test(all) && /alter table public\.capture_links enable row level security/.test(all), 'capture links are not readable by clients (no grants, RLS on)');
check(/provision_workspace[\s\S]*?grant execute on function private\.provision_workspace[^;]*to service_role/.test(allRaw), 'workspace provisioning is service-role only');

// 6. tests reference tables that exist
const tests = readFileSync(join(root, 'supabase', 'tests', 'milestone1.sql'), 'utf8');
const types = new Set([...all.matchAll(/create (?:type|domain) public\.(\w+)/g)].map((m) => m[1]));
const views = new Set([...all.matchAll(/create (?:or replace )?view public\.(\w+)/g)].map((m) => m[1]));
const fns = new Set([...all.matchAll(/create (?:or replace )?function public\.(\w+)/g)].map((m) => m[1]));
const renamedTables = [...all.matchAll(/alter table public\.(\w+)\s+rename to (\w+)/g)].map((m) => m[2]); // tables renamed by a later migration
const referenced = new Set([...tests.matchAll(/public\.(\w+)/g)].map((m) => m[1]).filter((n) => !types.has(n) && !fns.has(n)));
for (const r of referenced) check(tables.includes(r) || renamedTables.includes(r) || views.has(r), `test script references an existing table or view public.${r}`);
check(views.has('projected_payments') && /security_invoker\s*=\s*true/.test(all), 'projected_payments is a security_invoker view, so RLS applies');


// 7. every wait has a load animation (decision 91): see docs/Loading-Animations.md
import { readdirSync as lsDir, statSync } from 'node:fs';
const walk = (d) => lsDir(d).flatMap((n) => { const p = join(d, n); return statSync(p).isDirectory() ? walk(p) : [p]; });
const srcFiles = walk(join(root, 'src')).filter((f) => /\.(ts|tsx)$/.test(f));
// A "use server" file may only export async functions (and types): Next.js refuses to build anything else.
for (const f of srcFiles) {
  const t = readFileSync(f, 'utf8');
  if (!/^\s*(\/\*[\s\S]*?\*\/\s*)?['"]use server['"]/.test(t)) continue;
  const bad = [...t.matchAll(/^export\s+(?:const|let|var|class|enum|function(?!\*?\s*\w+\s*<?[^()]*>?\s*\()|(?!async)function)\b[^\n]*/gm)].filter((m) => !/^export\s+async\s+function/.test(m[0]));
  check(bad.length === 0, `${f.replace(root, '')} exports only async functions (found: ${bad.map((m) => m[0].slice(0, 50)).join(' | ')})`);
}
// Shared UI components are registered in docs/Design-System.md (decision 186), and the collapsible card is what Home's cards use.
{
  const ds = readFileSync(join(root, 'docs', 'Design-System.md'), 'utf8');
  for (const n of ['CollapsibleCard', 'Carousel', 'ReorderList', 'ReorderStack']) check(ds.includes('`' + n + '`') && srcFiles.some((f) => f.endsWith(n + '.tsx') || (n.startsWith('Reorder') && f.endsWith('Reorder.tsx'))), `${n} exists and is listed in docs/Design-System.md`);
  const home = readFileSync(join(root, 'src', 'app', '(app)', 'home', 'page.tsx'), 'utf8');
  const todo = readFileSync(join(root, 'src', 'components', 'TodoList.tsx'), 'utf8');
  for (const id of ['home-finishing', 'home-due30', 'home-reorder', 'home-summary']) check(home.includes(`id="${id}"`), `Home's ${id} card is collapsible`);
  check(todo.includes('id="home-todo"'), "Home's to-do card is collapsible");
  const board = readFileSync(join(root, 'src', 'components', 'HomeBoard.tsx'), 'utf8');
  check(board.includes('<ReorderStack'), 'Home cards can be rearranged');
  check(home.includes('<ViewCard id="home-arriving"') && home.includes('.arrival') && /products=\{/.test(home), 'Arriving soon has an order view and a product view with the Gantt typical end as the arrival (decision 234)');
  check(home.includes('<HomeBoard') && /id: "arriving"/.test(home) && /home-arriving/.test(home + readFileSync(join(root, 'src/components/ViewCard.tsx'), 'utf8')), 'Home has an Arriving soon tile and card');
  for (const id of ['home-open', 'home-owed', 'home-cycle', 'home-freight']) check(home.includes(`id="${id}"`), `Home's ${id} card is collapsible`);
  check(/fs:home-pins/.test(board) && /PanelActions/.test(board) && /aria-pressed/.test(board), 'Home tiles open cards that can be pinned (decision 190)');
  check(!/\btitle=/.test(board), 'HomeBoard uses data-tip, not title=');
  check(readFileSync(join(root, 'src', 'components', 'TodoList.tsx'), 'utf8').includes('<LocalPager') && /TODO_PAGE_SIZE = 6/.test(readFileSync(join(root, 'src', 'components', 'TodoList.tsx'), 'utf8')), 'the To-do list pages, 6 rows by default');
  const cat = readFileSync(join(root, 'src', 'app', '(app)', 'catalogue', 'page.tsx'), 'utf8');
  const inv = readFileSync(join(root, 'src', 'app', '(app)', 'inventory', 'page.tsx'), 'utf8');
  // The Catalogue's row menu lives in its own component, used by both the table rows and the cards (decision 328).
  const catMenu = readFileSync(join(root, 'src', 'components', 'ProductRowMenu.tsx'), 'utf8');
  check(cat.split('<ProductRowMenu').length === 3 && /"Restore"/.test(catMenu), 'Catalogue rows and cards share one menu, with Restore for archived products (decision 328)');
  check(catMenu.includes('<RowMenu') && inv.includes('<RowMenu') && catMenu.includes('/edit`') && cat.includes('stockLabel('), 'Catalogue and Inventory rows have the overflow menu and show stock as "N ctn"');
  check(!/carton left<\/Chip>/.test(cat + inv), 'Reorder status says just Reorder');
  check(/<DataTable kind="list" selectable/.test(cat) && /SelectionBar/.test(readFileSync(join(root, 'src', 'components', 'ProductSelection.tsx'), 'utf8')) && /export function (RowSelect|SelectAll|SelectionBar)/.test(readFileSync(join(root, 'src', 'components', 'TableSelection.tsx'), 'utf8')), 'Catalogue selection uses the shared DataTable selectable pattern');
  const cssAll = readFileSync(join(root, 'src', 'app', 'globals.css'), 'utf8');
  check(/\.dtable>tbody>tr:hover>td\{background:var\(--surface2\)\}/.test(cssAll) && !/\.otable tbody tr:hover/.test(cssAll), 'every table row uses the one DataTable hover state');
  check(/supplierAverages\(/.test(readFileSync(join(root, 'src', 'app', '(app)', 'suppliers', '[id]', 'page.tsx'), 'utf8')) && /o\.status === "delivered" && o\.delivered_on && o\.production_done_on/.test(readFileSync(join(root, 'src', 'lib', 'forecast.ts'), 'utf8')), 'supplier averages count only delivered orders with a ready date (decisions 287 and 321)');
  const supPage = readFileSync(join(root, 'src', 'app', '(app)', 'suppliers', '[id]', 'page.tsx'), 'utf8');
  check(supPage.indexOf('<PaneStats') > supPage.indexOf('<PaneHero') && ['id="details" anchor=', 'id="orders" anchor=', 'id="prices" anchor=', '<NotesSection'].map((k) => supPage.indexOf(k)).every((at, n, all) => at > (n ? all[n - 1] : supPage.indexOf('<SectionTabs'))), 'supplier record page: header, stats, tabs, then Details, Orders, Price book, Notes');
  check(!/Balance owed/.test(supPage), 'the supplier header has no balance owed');
  check(readFileSync(join(root, 'src', 'components', 'Carousel.tsx'), 'utf8').includes('<CarouselNav'), 'the carousel uses the shared CarouselNav');
  check(cat.includes('loadMarginPcts') && cat.includes('className="ptitlelink pnm"') && catMenu.includes('View details') && readFileSync(join(root, 'src', 'app', '(app)', 'inventory', 'page.tsx'), 'utf8').includes('View details'), 'product cards show margin, link the title, and the row menus include View details');
  check(!cat.includes('className="rowacts"><Link className="pcardopen"'), 'product cards have no footer links (the row menu has them)');
  { const wc = readFileSync(join(root, 'src', 'lib', 'workingCapital.ts'), 'utf8'); const wcp = readFileSync(join(root, 'src', 'app', '(app)', 'finances', 'WorkingCapital.tsx'), 'utf8'); check(wc.includes('AI_BAND') && wcp.includes('Not financial advice') && readFileSync(join(root, 'src', 'app', '(app)', 'orders', 'actions.ts'), 'utf8').split('queueCapitalRefresh(').length >= 5, 'working capital: the AI is held to a band, the disclaimer is shown and order events refresh it'); }
  check(readFileSync(join(root, 'src', 'lib', 'orderData.ts'), 'utf8').includes('ordersWithProduct') && readFileSync(join(root, 'src', 'app', '(app)', 'orders', 'page.tsx'), 'utf8').includes('product_text'), 'the Orders search matches products');
  check(readFileSync(join(root, 'src', 'lib', 'orderBoard.ts'), 'utf8').includes('orderPace') && readFileSync(join(root, 'src', 'app', '(app)', 'orders', 'page.tsx'), 'utf8').includes('view === "board"'), 'the Orders board shows pace against the supplier typical cycle');
  check(readFileSync(join(root, 'src', 'components', 'OrderBoard.tsx'), 'utf8').includes('changeOrderStatus') && readFileSync(join(root, 'src', 'components', 'OrderBoard.tsx'), 'utf8').includes('onDrop') && readFileSync(join(root, 'src', 'app', '(app)', 'orders', 'OrdersBoard.tsx'), 'utf8').includes('<LiveSearch'), 'the Orders board can drag orders between columns and has search');
  check(readFileSync(join(root, 'src', 'app', '(app)', 'orders', '[id]', 'RecordPaymentForm.tsx'), 'utf8').includes('in_production') && readFileSync(join(root, 'src', 'app', '(app)', 'orders', '[id]', 'page.tsx'), 'utf8').includes('<RecordPaymentForm'), 'a payment on a Pending order asks to move it to In production');
  check(readFileSync(join(root, 'src', 'components', 'CapturePhone.tsx'), 'utf8').includes('capture_remove_photo'), 'the phone capture page can remove a photo');
  check(home.includes('loadOnOrder') && readFileSync(join(root, 'src', 'app', '(app)', 'inventory', 'page.tsx'), 'utf8').includes('loadOnOrder') && readFileSync(join(root, 'src', 'app', '(app)', 'catalogue', 'page.tsx'), 'utf8').includes('OnOrderChip'), 'a low product on an In production or Shipped order shows as On order, not Reorder');
  check(/<Button href=\{`\/orders\/new\?product=/.test(home) && !/<Link className="btn primary" href=\{`\/orders\/(new\?product|\$\{)/.test(home), 'buttons repeated on every Reorder soon row use the secondary Button (green outline), not the green primary');
  check(readFileSync(join(root, 'src', 'components', 'BreakCarton.tsx'), 'utf8').includes('<Button buttonRef') && /<Button href="#" disabled[^>]*icon=\{<ArrowUpRight \/>\}/.test(readFileSync(join(root, 'src', 'app', '(app)', 'orders', 'page.tsx'), 'utf8')) && !/trackbtn/.test(readFileSync(join(root, 'src', 'app', 'globals.css'), 'utf8')), 'Track is the secondary Button with a trailing arrow (disabled version too) and Break carton is a secondary Button');
check(readFileSync(join(root, 'src', 'components', 'CapitalApproach.tsx'), 'utf8').includes('aria-pressed={choice === k}') && readFileSync(join(root, 'src', 'app', '(app)', 'finances', 'WorkingCapital.tsx'), 'utf8').includes('<CapitalApproach current={approach} />') && readFileSync(join(root, 'src', 'app', '(app)', 'finances', 'capital-actions.ts'), 'utf8').includes('export async function setCapitalApproach'), 'the Working capital tab has the Conservative / Moderate / Aggressive switch, which saves the approach and works the estimate out again');
check(/20261222000200_working_capital_approach/.test(readdirSync(join(root, 'supabase', 'migrations')).join('\n')), 'the working capital approach has its migration');
  check(readFileSync(join(root, 'src', 'lib', 'orderGantt.ts'), 'utf8').includes('ganttRows') && readFileSync(join(root, 'src', 'app', '(app)', 'orders', 'page.tsx'), 'utf8').includes('view === "gantt"'), 'the Orders page has a Gantt chart');
  check(!/selcol/.test(cat) && /\.listpage:not\(\.boardpage\):not\(\.qvsplit\) :is\(\.otablewrap,\.tablewrap,\.dtwrap\)/.test(readFileSync(join(root, 'src', 'app', 'globals.css'), 'utf8')), 'Catalogue has no reserved checkbox column and list pages scroll DataTable wrappers');
  const strayTables = srcFiles.filter((f) => !f.endsWith('DataTable.tsx') && /<table[\s>]/.test(readFileSync(f, 'utf8')));
  check(strayTables.length === 0, 'every table renders through DataTable (stray <table>: ' + strayTables.join(', ') + ')');
  const css = readFileSync(join(root, 'src', 'app', 'globals.css'), 'utf8');
  check(!/\.otable(?:\.[\w-]+)* (?:th|td)\b[^{]*\{[^}]*padding/.test(css), 'table cell padding is set only in the .dtable block');
  check(home.includes('<QvList ') && !home.includes('className="plain"'), 'Home lists use the shared list row (decision 270)');
  check(/tone: needs\.length \? "alert"/.test(home), 'Reorder soon is red only when something needs reordering');
  check(!/id: "freight"[^\n]*tone: "(violet|alert)"/.test(home), 'Freight to record is not red');
  check(todo.includes('<ReorderList'), 'Open and On hold tasks can be rearranged');
}
const registry = readFileSync(join(root, 'docs', 'Loading-Animations.md'), 'utf8');
const rel = (f) => f.slice(root.length + 1).split('\\').join('/');
// browser-side uploads only: a server action that stores a file is waited on by the screen that calls it
const uploaders = srcFiles.filter((f) => /^['"]use client['"]/.test(readFileSync(f, 'utf8')) && /\.upload\(/.test(readFileSync(f, 'utf8')) && /storage\s*\.from\(/.test(readFileSync(f, 'utf8')));
for (const f of uploaders) check(/FunLoader/.test(readFileSync(f, 'utf8')), `${rel(f)} uploads files and shows the FunLoader`);
const loaderUsers = srcFiles.filter((f) => !f.endsWith('FunLoader.tsx') && /<FunLoader\b/.test(readFileSync(f, 'utf8')));
for (const f of loaderUsers) check(registry.includes(rel(f)), `${rel(f)} uses the FunLoader and is listed in docs/Loading-Animations.md`);

// 8. Hover text (decision 98): one shared hover card. The browser's own title tooltips and SVG <title> tips look different in every
// browser and do not work on a phone, so screens use data-tip (plain text) or HoverCard (rich content) instead.
for (const f of srcFiles.filter((x) => /\.tsx$/.test(x))) {
  const t = readFileSync(f, 'utf8');
  check(!/<[A-Za-z][\w.]*\b[^<>]*\stitle=/.test(t) && !/<title>\{/.test(t), `${rel(f)} uses data-tip or HoverCard, not a title attribute`);
}

// 9. Search (decision 102): every list screen searches the same way, through the shared LiveSearch box, and a paged list searches
// everything after filtering the rows on screen (the `server` option). No screen makes its own search input. The one exception is
// FoldList (decision 275), which searches a section of a record page so that two can sit on one page.
for (const f of srcFiles.filter((x) => /\.tsx$/.test(x) && !x.endsWith('LiveSearch.tsx') && !x.endsWith('FoldList.tsx'))) {
  const t = readFileSync(f, 'utf8');
  check(!/type=["']search["']|name=["']q["']/.test(t), `${rel(f)} uses the shared LiveSearch box instead of its own search input`);
  if (/<Pagination\b/.test(t) && /<LiveSearch\b/.test(t)) check(/<LiveSearch\b[^>]*\sserver\b/.test(t), `${rel(f)} is paged, so its LiveSearch searches the whole list (server)`);
}

// 10. Field-level validation (decisions 107, 109): problems show on the fields, all at once, in the shared red style.
//  - the .ferr style is only written by the shared pieces (FieldError component, fieldErrorsDom); screens never hand-build it
//  - a screen with a required field turns the browser's own pop-up validation off (noValidate, which ActionForm does for you),
//    otherwise the browser stops at the first empty field and the app's messages never appear
//  - the style beats the grey caption style that .field labels give their spans
for (const f of srcFiles.filter((x) => /\.tsx?$/.test(x) && !/FieldError\.tsx$|fieldErrorsDom\.ts$/.test(x))) {
  check(!/className=\{?["'`][^"'`]*\bferr\b/.test(readFileSync(f, 'utf8')), `${rel(f)} uses the shared FieldError component instead of building its own field message`);
}
// PaymentFields is only the fields: its form is the ActionForm in RecordPaymentForm.
for (const f of srcFiles.filter((x) => /\.tsx$/.test(x) && !/PaymentFields\.tsx$/.test(x))) {
  const t = readFileSync(f, 'utf8');
  if (/<(input|select|textarea)\b[^>]*\srequired\b/.test(t)) check(/noValidate|<ActionForm\b/.test(t), `${rel(f)} has required fields, so its form turns off the browser's own validation (noValidate or ActionForm)`);
}
check(/\.field>\.ferr/.test(readFileSync(join(root, 'src', 'app', 'globals.css'), 'utf8')), 'the field message style also wins inside .field labels');

// List screens (decisions 128 and 239): every screen whose page IS a list uses the `listpage` wrapper; the page scrolls as a whole with the
// column titles and the pager sticking. Add a new list screen to this list.
for (const f of ['orders/page.tsx', 'catalogue/page.tsx', 'inventory/page.tsx', 'inventory/received/page.tsx', 'suppliers/page.tsx', 'finances/page.tsx']) {
  check(/className="listpage"/.test(readFileSync(join(root, 'src', 'app', '(app)', f), 'utf8')), `${f} is a list screen and uses the listpage wrapper`);
}

// The list-screen page is exactly one window tall (decision 138): the browser's default 8px body margin (top and bottom) must be taken out of the
// height, or the page is 16px taller than the window, can scroll a little, and the top bar jumps 8px between list and other screens.
{
  const css = readFileSync(join(root, 'src', 'app', 'globals.css'), 'utf8');
  check(/body:has\(:is\(\.boardpage,\.qvsplit\)\)\{height:calc\(100vh - 16px\);/.test(css), 'the list-screen page height leaves room for the 8px body margin (no scrolling slack, top bar does not jump)');
  check(!/body:has\(:is\(\.boardpage,\.qvsplit\)\)\{height:100vh;/.test(css), 'the list-screen page is not a plain 100vh (that is 16px too tall)');
}

// Home's Daily summary (decision 139): sentences with order links are running text, not a two-column row.
{
  const css = readFileSync(join(root, 'src', 'app', 'globals.css'), 'utf8');
  check(/ul\.plain\.insights li\{display:block\}/.test(css), 'the Daily summary sentences flow as running text (no spread-out order numbers)');
  check(/fallback=\{insights\}/.test(readFileSync(join(root, 'src', 'app', '(app)', 'home', 'page.tsx'), 'utf8')), 'Home gives the Daily summary sentences to the summary carousel');
}

// Unsaved changes (decisions 118 and 140): every screen with a form that has several fields asks before it is left with typed changes.
// A screen that has the guard opens the next screen after a save with navigateAfterSave, never router.push, so a save is not mistaken for walking away.
{
  const src = (f) => readFileSync(join(root, f), 'utf8');
  for (const f of ['src/components/OrderLinesEditor.tsx', 'src/components/ProductForm.tsx', 'src/components/NewOrderForm.tsx']) {
    check(/<UnsavedGuard dirty=\{/.test(src(f)), `${f} warns before leaving with unsaved changes`);
  }
  for (const f of ['src/components/ProductForm.tsx', 'src/components/NewOrderForm.tsx']) {
    check(!/router\.push\(/.test(src(f)) && /navigateAfterSave\(router/.test(src(f)), `${f} opens the next screen after a save with navigateAfterSave`);
  }
  // Every ActionForm that has typed fields turns the guard on. Forms with only buttons (remove, cancel, void, archive, change role...) and the
  // supplier price card (its Cancel leaves the typed value in the box) are left out on purpose.
  const guardedForms = [
    ['src/components/SupplierForm.tsx', 1], ['src/app/(app)/orders/[id]/receive/page.tsx', 1], ['src/components/InlineEdit.tsx', 1], ['src/components/CartonCount.tsx', 1],
    ['src/app/(app)/catalogue/[id]/page.tsx', 1], ['src/app/(app)/catalogue/categories/page.tsx', 4], ['src/app/(app)/orders/[id]/page.tsx', 2], ['src/app/(app)/orders/[id]/RecordPaymentForm.tsx', 1], ['src/app/(app)/workspace/page.tsx', 2],
  ];
  for (const [f, n] of guardedForms) {
    check((src(f).match(/<ActionForm[^>]*\bguard\b/g) || []).length >= n, `${f} has ${n} ActionForm${n > 1 ? 's' : ''} with the unsaved-changes guard on`);
  }
  check(/<UnsavedGuard dirty=\{/.test(src('src/components/ShopifyImport.tsx')), 'the Shopify import warns before leaving with a file loaded and not imported');
  check(/<UnsavedController \/>/.test(src('src/app/(app)/layout.tsx')), 'the app layout mounts the one shared unsaved-changes controller');
  check(/guard && <UnsavedGuard/.test(src('src/components/ActionForm.tsx')) && /navigateAfterSave\(router, res\.redirectTo\)/.test(src('src/components/ActionForm.tsx')), 'ActionForm guard option shows the warning and opens redirects with navigateAfterSave');
}

// Confirmations are modals (backlog 39, decision 141): one shared ConfirmDialog, never an inline "are you sure" on the page.
{
  const src = (f) => readFileSync(join(root, f), 'utf8');
  for (const f of ['src/components/NewOrderForm.tsx', 'src/components/RemoveDocumentButton.tsx', 'src/components/CartonCount.tsx']) {
    check(/<ConfirmDialog\b/.test(src(f)), `${f} asks for confirmation in the shared modal`);
  }
  check(!/className="note">Changing supplier/.test(src('src/components/NewOrderForm.tsx')), 'New order does not show the supplier-change notice inline');
  check(!/Remove this document from the order\?<\/span>/.test(src('src/components/RemoveDocumentButton.tsx')), 'Remove document does not ask inline');
  // Only the shared pieces draw their own <dialog>: the confirmation, the unsaved-changes warning, the add-a-supplier-price form and FormDialog (decision 274).
  const dialogOwners = new Set(['src/components/ConfirmDialog.tsx', 'src/components/UnsavedGuard.tsx', 'src/components/AddSupplierPriceDialog.tsx', 'src/components/FormDialog.tsx']);
  const stray = [];
  const walk = (d) => { for (const e of readdirSync(join(root, d), { withFileTypes: true })) { const p = `${d}/${e.name}`; if (e.isDirectory()) walk(p); else if (/\.tsx$/.test(e.name) && /<dialog\b/.test(src(p)) && !dialogOwners.has(p)) stray.push(p); } };
  walk('src');
  check(stray.length === 0, `no screen draws its own <dialog> (use ConfirmDialog)${stray.length ? ': ' + stray.join(', ') : ''}`);
}

// Timing logs (backlog 38, decision 142): every database call is timed and the main screens log one line per load.
{
  const src = (f) => readFileSync(join(root, f), 'utf8');
  check(/global: \{ fetch: timedFetch\(\) \}/.test(src('src/lib/supabase/server.ts')), 'the server Supabase client times every call');
  check(/global: \{ fetch: timedFetch\(\) \}/.test(src('src/middleware.ts')), 'the sign-in check in the middleware is timed');
  for (const f of ['layout.tsx', 'home/page.tsx', 'catalogue/page.tsx', 'catalogue/[id]/page.tsx', 'inventory/page.tsx', 'inventory/received/page.tsx', 'orders/page.tsx', 'orders/[id]/page.tsx', 'orders/new/page.tsx', 'suppliers/page.tsx', 'suppliers/[id]/page.tsx', 'finances/page.tsx']) {
    check(/export default timedPage\(/.test(src(`src/app/(app)/${f}`)), `(app)/${f} logs its load time`);
  }
  check(!/from "node:async_hooks"/.test(src('src/lib/timing.ts')), 'timing.ts has no Node-only imports (it runs in the middleware)');
}

// The order History shows an order-date change (backlog 50, decision 143).
check(/order_date_change: "Order date changed"/.test(readFileSync(join(root, 'src', 'app', '(app)', 'orders', '[id]', 'page.tsx'), 'utf8')), 'the order History labels an order-date change');

// Unit costs (decision 135): every unit cost box is the shared CostInput, which stops a third decimal being typed.
for (const f of srcFiles.filter((x) => /\.tsx$/.test(x) && !/CostInput\.tsx$/.test(x))) {
  const t = readFileSync(f, 'utf8');
  check(!/<input[^>]*name="unit_cost"/.test(t), `${rel(f)} uses CostInput, not a plain input, for a unit cost`);
}
for (const f of ["src/components/OrderLinesEditor.tsx", "src/components/NewOrderForm.tsx", "src/components/SupplierPriceCard.tsx"]) {
  check(/<CostInput\b/.test(readFileSync(f, 'utf8')), `${f} uses the shared CostInput`);
}

// Start an order from a product (decision 137): the Catalogue rows and cards, the quick-view drawer and the product page each link to New order with the product.
for (const f of ['components/ProductRowMenu.tsx', 'app/(app)/catalogue/[id]/page.tsx']) {
  check(/orders\/new\?product=/.test(readFileSync(join(root, 'src', f), 'utf8')), `${f} links to New order with the product`);
}
check(/orders\/new\?product=/.test(readFileSync(join(root, 'src', 'components', 'ProductQuickView.tsx'), 'utf8')), 'the product quick-view drawer links to New order with the product');

// Column sorting (decision 136): every list screen lets the person sort by clicking a column title (SortTh), or, for a list of cards,
// by the sort chips (SortBar). A new list screen has to do the same.
for (const f of ['orders/page.tsx', 'catalogue/page.tsx', 'inventory/page.tsx', 'inventory/received/page.tsx', 'finances/page.tsx']) {
  check(/<SortTh\b/.test(readFileSync(join(root, 'src', 'app', '(app)', f), 'utf8')), `${f} sorts by column title (SortTh)`);
}
check(/<SortBar\b/.test(readFileSync(join(root, 'src', 'app', '(app)', 'suppliers/page.tsx'), 'utf8')), 'suppliers/page.tsx sorts with the sort chips (SortBar)');

// Search placement (decision 132): every search box on a list screen is inside the shared SearchRow (the row under the title row),
// never in the page header.
for (const f of srcFiles.filter((x) => /\.tsx$/.test(x) && !/LiveSearch\.tsx$|SearchRow\.tsx$/.test(x))) {
  const t = readFileSync(f, 'utf8');
  const all = (t.match(/<LiveSearch\b/g) || []).length;
  if (!all) continue;
  const inside = [...t.matchAll(/<SearchRow>([\s\S]*?)<\/SearchRow>/g)].reduce((n, m) => n + (m[1].match(/<LiveSearch\b/g) || []).length, 0);
  check(inside === all, `${rel(f)} puts every search box in the shared SearchRow (under the title row, not in the page header)`);
}

// Paging (decision 159): a paged list screen with a search row shows where you are and the page size in that row (PageInfo, right of the
// search box), and its Pagination at the bottom is only the centered page buttons (info={false}).
for (const f of srcFiles.filter((x) => /\.tsx$/.test(x))) {
  const t = readFileSync(f, 'utf8');
  if (!/<Pagination\b/.test(t) || !/<SearchRow>/.test(t)) continue;
  const row = (t.match(/<SearchRow>([\s\S]*?)<\/SearchRow>/) || [])[1] || '';
  check(/<PageInfo\b/.test(row) && /<Pagination\b[^\n]*info=\{false\}/.test(t), `${rel(f)} puts the page count and page size in its search row (PageInfo) and centers the page buttons at the bottom`);
}

// Dates (decision 125): every date field is the shared DatePicker, never the browser's own calendar.
for (const f of srcFiles.filter((x) => /\.tsx$/.test(x))) {
  check(!/<input\b[^>]*\stype=["']date["']/.test(readFileSync(f, 'utf8')), `${rel(f)} uses the shared DatePicker instead of an <input type="date">`);
}

// Small labels (decision 112): every status word, warning and category label is the shared Chip. Screens never hand-build one.
//  - no screen writes the old tag / pill / itag classes itself
//  - every tone the Chip component offers has a colour rule, and there are no leftover rules for the old classes
const chipSrc = readFileSync(join(root, 'src', 'components', 'Chip.tsx'), 'utf8');
for (const f of srcFiles.filter((x) => /\.tsx$/.test(x) && !/Chip\.tsx$/.test(x))) {
  check(!/["'`\s]((tag|itag)(\s+(ok|warn|late|info|run))?|pill\s+s-[\w$\{\}]+)["'`]/.test((readFileSync(f, 'utf8').match(/className=(\{[^}]*\}|"[^"]*")/g) || []).join('\n')), `${rel(f)} uses the shared Chip for small labels (no hand-built tag/pill classes)`);
}
const cssAll = readFileSync(join(root, 'src', 'app', 'globals.css'), 'utf8');
const tones = (/export type ChipTone = ([^;]+);/.exec(chipSrc)?.[1].match(/"(\w+)"/g) || []).map((x) => x.replace(/"/g, ''));
check(tones.length >= 6, 'the Chip component lists its tones');
for (const tn of tones.filter((x) => x !== 'neutral')) check(new RegExp(`\\.lbl-${tn}\\{`).test(cssAll), `the Chip tone "${tn}" has a colour rule`);
check(!/\.(tag|pill|itag)\b[.:{\s]|\.s-(pending|in_production|shipped|delivered|canceled|archived|voided)\b/.test(cssAll), 'no leftover styles for the old label classes');

// Shopify connection (decision 148): the secrets stay on the server and the redirect is verified.
{
  const read = (f) => readFileSync(f, 'utf8');
  const touchesToken = srcFiles.filter((f) => /access_token_encrypted/.test(read(f)));
  check(touchesToken.length === 0, 'the saved Shopify token column is never read by app code (only the owner-only functions touch it)');
  const clientSide = srcFiles.filter((f) => /^['"]use client['"]/.test(read(f)));
  check(clientSide.every((f) => !/SHOPIFY_CLIENT_SECRET|SHOPIFY_TOKEN_KEY|secretBox|node:crypto/.test(read(f))), 'no browser code touches the Shopify secrets, the token key or the crypto helpers');
  check(srcFiles.every((f) => !/NEXT_PUBLIC_SHOPIFY/.test(read(f))), 'no Shopify setting is exposed to the browser (nothing named NEXT_PUBLIC_SHOPIFY)');
  const cb = read(join(root, 'src', 'app', 'api', 'shopify', 'callback', 'route.ts'));
  check(/verifyShopifyHmac/.test(cb) && /readAttempt/.test(cb) && /attempt\.state/.test(cb) && /encryptSecret/.test(cb), 'the Shopify callback verifies the signature and the attempt, and saves the token encrypted');
  check(/SHOPIFY_SCOPES\s*=\s*"read_products"/.test(read(join(root, 'src', 'lib', 'shopifyAuth.ts'))), 'the Shopify connection asks for read-only product access and nothing more');
}

if (process.argv.includes('--verbose')) for (const p of passes) console.log('PASS', p);
// Shared Sheet (decision 154): side drawers and bottom sheets all come from components/Sheet.tsx, never hand-built.
for (const f of srcFiles.filter((x) => /\.tsx$/.test(x) && !/components[\\/]Sheet\.tsx$/.test(x))) {
  const t = readFileSync(f, 'utf8');
  check(!/className="(drawer|sheet|bsheet)[ "-]/.test(t), `${rel(f)} uses the shared Sheet, not its own drawer or bottom sheet`);
}

{
  const css = readFileSync(join(root, 'src', 'app', 'globals.css'), 'utf8');
  check(/\.listpage:is\(\.boardpage,\.qvsplit\)>\.kanban\{[^}]*overflow-y:auto/.test(css), 'the Board scrolls inside the fixed page layout (its columns are a direct child of the page)');
  const page = readFileSync(join(root, 'src', 'app', '(app)', 'orders', 'page.tsx'), 'utf8');
  const board = readFileSync(join(root, 'src', 'components', 'OrderBoard.tsx'), 'utf8');
  check(page.includes('orderTimeline(') && board.includes('orderTimeline('), 'Cards view and Board build their date line from orderTimeline (decision 242)');
}

{
  const page = readFileSync(join(root, 'src', 'app', '(app)', 'orders', 'page.tsx'), 'utf8');
  const data = readFileSync(join(root, 'src', 'lib', 'orderData.ts'), 'utf8');
  check(page.includes('<SortSelect choices={sortChoices}') && ['date:desc','est:asc','total:desc','products:desc'].every((k) => page.includes(k)), 'the Orders search row has a Sort menu with order date, estimated delivery, value and product count, each both ways (decision 243)');
  check(/\.listpage>\.pagehead\{margin:0;padding:18px 0 12px\}/.test(readFileSync(join(root, 'src', 'app', 'globals.css'), 'utf8')), 'every list page title row has the same box, pinned or not, so titles never move between views (decision 244)');
  check(/date: "order_date"/.test(data) && /products: "product_count"/.test(data), 'Orders sort keys date and products map to database columns');
}

{
  const page = readFileSync(join(root, 'src', 'app', '(app)', 'catalogue', 'page.tsx'), 'utf8');
  const css = readFileSync(join(root, 'src', 'app', 'globals.css'), 'utf8');
  check(page.includes('stockLine(') && page.includes('className="pstock"') && page.includes('className="pcfoot"'), 'Catalogue product cards use the stock line and the price footer (decision 245)');
  check(/\.pcard \.pnm\{[^}]*-webkit-line-clamp:2[^}]*height:2\.44em/.test(css) && /\.pcfoot\{[^}]*min-height:56px/.test(css), 'product card name and footer have fixed heights so every card is the same height');
}

{
  const cc = readFileSync(join(root, 'src', 'components', 'CollapsibleCard.tsx'), 'utf8');
  const hb = readFileSync(join(root, 'src', 'components', 'HomeBoard.tsx'), 'utf8');
  const css = readFileSync(join(root, 'src', 'app', 'globals.css'), 'utf8');
  check(cc.includes('useStartsClosed(id)') && hb.includes('export function useStartsClosed') && hb.includes('fs:card:${id}'), 'a card pinned to Home starts folded to a row, and a card you just pinned stays open (decision 246)');
  check(/\.home-cell>\.card\.closed\{flex:none\}/.test(css), 'a folded Home card does not stretch to match the card beside it');
}

{
  const sp = readFileSync("src/app/(app)/suppliers/page.tsx", "utf8");
  check(/wa\.me\//.test(sp) && /className="swa"/.test(sp) && sp.indexOf('className="swa"') > sp.indexOf("</Link>", sp.indexOf('className="scard"')), "supplier card links to WhatsApp via wa.me, outside the card link");
  check(!/<b className="mono">\{s\.phone/.test(sp), "supplier card does not show the phone number");
  const hp = readFileSync("src/app/(app)/home/page.tsx", "utf8");
  const sn = readFileSync("src/lib/snooze.ts", "utf8");
  check(/snoozeActive/.test(hp) && /SnoozeButton/.test(hp), "Home Reorder soon uses snoozes");
  check(/stock_at_snooze > 0 && cartonsOnHand <= 0/.test(sn), "a snooze ends early when the product runs out");
  check(!/<button[^>]*className="btn"/.test(readFileSync("src/components/SnoozeButton.tsx", "utf8")), "SnoozeButton uses the Button component");
}
{
  const sw = readFileSync("src/components/SwipeSnooze.tsx", "utf8");
  const rc = readFileSync("src/components/QvList.tsx", "utf8");
  check(/pointerType !== "touch"/.test(sw) && /touch-action:pan-y/.test(readFileSync("src/app/globals.css", "utf8")), "the snooze swipe is touch-only and keeps vertical scrolling");
  check(/SwipeSnooze/.test(rc) && /qvslot/.test(rc), "the list row supports the snooze slot and swipe");
  check(/className="snz"/.test(readFileSync("src/components/SnoozeButton.tsx", "utf8")) && /\.qvitem:hover \.snz/.test(readFileSync("src/app/globals.css", "utf8")), "the snooze clock shows on row hover and focus");
}
{
  const hb = readFileSync("src/components/HomeBoard.tsx", "utf8");
  const hp = readFileSync("src/app/(app)/home/page.tsx", "utf8");
  check(/className="hmetrics"/.test(hb) && /const MONEY = \["owed", "due30"\]/.test(hb), "Home metrics are one card with the money figures in a band");
  check(!/id: "todo"/.test(hp), "the To-do metric tile is removed");
}
{
  const css = readFileSync("src/app/globals.css", "utf8");
  check(/\.card\.collapsible\.closed>\.cardhead\{flex-wrap:nowrap\}/.test(css) && /\.card\.collapsible\.closed \.cc-aside\{flex:none/.test(css), "a folded card keeps its header on one line");
}
{
  const rd = (f) => readFileSync(join(root, f), 'utf8');
  const home = rd('src/app/(app)/home/page.tsx');
  check(home.includes('fit={{ cols, action }}') && home.includes('Add freight') && home.includes('head: "Est. arrival"'), 'Home order rows show their key figure under a column heading (decision 270)');
  check(rd('src/app/globals.css').includes('.qvlist.fit{display:block;container-type:inline-size') && /@container \(min-width:760px\)/.test(rd('src/app/globals.css')), 'a list in a card shows the full row only when the card is wide (decision 270)');
}
{
  const rd = (f) => readFileSync(join(root, f), 'utf8');
  check(/PreviewHost root="Inventory"/.test(rd('src/components/InventoryQuickView.tsx')) && /<InventoryQuickView version=/.test(rd('src/app/(app)/inventory/page.tsx')), 'Inventory uses the shared side pane and refreshes it when stock changes (decision 264)');
}
{
  const rd = (f) => readFileSync(join(root, f), 'utf8');
  check(['orders', 'catalogue', 'inventory'].every((n) => /SortSelect className="statusbtn"/.test(rd(`src/app/(app)/${n}/page.tsx`))), 'every list with a preview has a filter dropdown beside it (decision 265)');
}
{
  const rd = (f) => readFileSync(join(root, f), 'utf8');
  check(['orders', 'catalogue', 'inventory'].every((n) => /<QvList /.test(rd(`src/app/(app)/${n}/page.tsx`))), 'every list beside a preview uses the shared small table (decision 266)');
}
{
  // Lists and previews (docs/Design-System.md): the shared parts, and one row type for the table and the side list.
  const rd = (f) => readFileSync(join(root, f), 'utf8');
  const css = rd('src/app/globals.css');
  const rowType = css.slice(css.indexOf('/* One type for every list row'));
  check(/## Lists and previews/.test(rd('docs/Design-System.md')), 'the design system records the lists and previews pattern');
  for (const n of ['orders', 'catalogue', 'inventory']) {
    const page = rd(`src/app/(app)/${n}/page.tsx`);
    const cls = (page.match(/(qvtable|invtable|qvrows)\b"/) || [])[1];
    check(!!cls && rowType.includes(`.${cls}`), `${n}: the table is included in the shared row type (decision 268)`);
    check(!/className="qvitem/.test(page), `${n}: the side list is built with QvList, not by hand`);
  }
}
{
  // Record pages (docs/Design-System.md, decision 271): built from the side pane's parts.
  const rd = (f) => readFileSync(join(root, f), 'utf8');
  const page = rd('src/app/(app)/catalogue/[id]/page.tsx');
  check(['<PaneHero', '<PaneStats', '<PaneCrumbs', '<SectionTabs', '<PageSection', '<QvList '].every((x) => page.includes(x)), 'the product page is built from the pane parts, tabs, sections and list rows');
  check(page.includes('productHeader(') && rd('src/components/ProductQuickView.tsx').includes('productHeader('), 'the product page and preview share one header');
  check(rd('src/components/SidePane.tsx').includes('<PageSection') && rd('src/components/PageSection.tsx').includes('fs:sections:'), 'sections collapse the same way in the pane, remembered per kind of page');
  check(!/ImageUpload/.test(page) && /<ImageUpload allowPaste/.test(rd('src/app/(app)/catalogue/[id]/edit/page.tsx')), 'product image controls are on Edit product');
}

{
  // A server file may only render what a "use client" file exports. Reading a value or calling a function from one builds fine
  // but throws when the page loads, so only component names (PascalCase) and types may be imported.
  const text = new Map(srcFiles.filter((f) => /\.tsx?$/.test(f)).map((f) => [rel(f).replace(/\\/g, '/'), readFileSync(f, 'utf8')]));
  const isClient = (s) => /^\s*(?:(?:\/\/[^\n]*\n|\/\*[\s\S]*?\*\/)\s*)*["']use client["']/.test(s ?? '');
  for (const [file, s] of text) {
    if (isClient(s)) continue;
    for (const m of s.matchAll(/import\s+\{([^}]*)\}\s+from\s+"@\/([^"]+)"/g)) {
      const target = [`src/${m[2]}.ts`, `src/${m[2]}.tsx`].find((t) => text.has(t));
      if (!target || !isClient(text.get(target))) continue;
      const bad = m[1].split(',').map((n) => n.trim().split(' as ')[0]).filter((n) => n && !n.startsWith('type ') && !/^[A-Z]\w*[a-z]\w*$/.test(n));
      check(bad.length === 0, `${file} imports only components from the client file ${target}${bad.length ? ` (not ${bad.join(', ')})` : ''}`);
    }
  }
}

// A class that sets display beats the hidden attribute, so the closed "•••" menu needs its own rule (decision 271).
check(readFileSync(join(root, 'src', 'app', 'globals.css'), 'utf8').includes('.moremenu-list[hidden]{display:none}'), 'the closed overflow menu is really hidden');

{
  // Overflow menus (docs/Design-System.md, decision 272): one look everywhere.
  const css = readFileSync(join(root, 'src', 'app', 'globals.css'), 'utf8');
  check(css.includes('button.sp-tg:hover,button.sp-tg:active{background:none'), 'section headings have no hover fill');
  for (const f of ['src/components/MoreMenu.tsx', 'src/components/RowMenu.tsx']) {
    const t = readFileSync(join(root, f), 'utf8');
    check(t.includes('ico ovbtn') && t.includes('<OverflowDots'), `${f} opens from the shared plain ellipsis`);
  }
  check(css.includes('.moremenu-list>button.danger{background:transparent'), 'overflow menu items have no fill, delete included');
}

{
  // The order page is a record page like the product page (docs/Design-System.md, decision 274).
  const rd = (f) => readFileSync(join(root, f), 'utf8');
  const page = rd('src/app/(app)/orders/[id]/page.tsx');
  check(['<PaneHero', '<PaneStats', '<PaneCrumbs', '<SectionTabs', '<PageSection', '<QvList '].every((x) => page.includes(x)), 'the order page is built from the pane parts, tabs, sections and list rows');
  check(page.includes('orderHeader(') && rd('src/components/OrderQuickView.tsx').includes('orderHeader('), 'the order page and preview share one header');
  check(page.indexOf('id="freight"') < page.indexOf('id="payments"'), 'Freight sits above Payments');
  check(rd('src/components/DatePicker.tsx').includes('closest("dialog")'), 'the date picker opens inside a pop-up form, not behind it');
}
// Show all N and search-to-pick (decision 276).
for (const f of srcFiles.filter((x) => /\.tsx$/.test(x) && !/ShowAll\.tsx$|HoverCard|catalogue[\\/]page\.tsx$/.test(x))) {
  check(!/[>`"](Show|View) all (\{|\$\{|\d)/.test(readFileSync(f, 'utf8')), `${rel(f)} uses the shared ShowAll for "Show all N"`);
}
for (const f of ['NewOrderForm.tsx', 'PriceBookPicker.tsx']) check(readFileSync(join(root, 'src', 'components', f), 'utf8').includes('<SearchField'), `${f} searches with SearchField, which can be closed`);

// Switching what a graph shows leaves the page where it is (decision 277).
for (const f of ['components/TrendsChart.tsx', 'app/(app)/catalogue/[id]/page.tsx', 'app/(app)/suppliers/[id]/page.tsx']) {
  const src = readFileSync(join(root, 'src', f), 'utf8');
  const toggles = src.match(/<Link[^\n]*href=\{(rangeHref|freight\.|href\()[^\n]*/g) ?? [];
  check(toggles.length > 0 && toggles.every((l) => l.includes('replace scroll={false}')) && !src.includes('#trends'), `${f}: graph toggles do not move the page`);
}

// A bar with an unpaid part is still one bar with one hover (decision 278).
check((readFileSync(join(root, 'src', 'components', 'BarChart.tsx'), 'utf8').match(/data-tip=/g) ?? []).length === 2 && readFileSync(join(root, 'src', 'app', 'globals.css'), 'utf8').includes('.ch-paid{fill:var(--accent);pointer-events:none}'), 'the paid part of a bar does not take the hover');

for (const f of failures) console.log('FAIL', f);
console.log(`\n${passes.length} passed, ${failures.length} failed`);
process.exit(failures.length ? 1 : 0);

// Buttons share one shape (decision 119): the primary and danger variants only change colour, never the corner radius.
{
  const css = readFileSync(join(root, 'src', 'app', 'globals.css'), 'utf8');
  const variants = css.match(/(?:a\.btn|button)\.(?:primary|danger)[^{}]*\{[^}]*\}/g) || [];
  check(variants.length > 0 && variants.every((r) => !/border-radius/.test(r)), 'primary and danger buttons do not set their own corner radius (one shape for every button)');
}


