# FetchSpress design system: shared UI components

One place that says which shared component to use for what. **If a screen needs one of these, use it; do not build a lookalike.** New shared components are added here in the same PR that creates them (a static check fails if a listed component is missing). Related registries: `docs/Hover-States.md` (hover cards), `docs/Loading-Animations.md` (waits). Decision numbers point to `docs/Phase-1-Requirements.md`.

## Components

| Component | Use it for | Notes |
|---|---|---|
| `CollapsibleCard` (`src/components/CollapsibleCard.tsx`) | Any card on a page of several cards that people may want to fold away | See below. Decision 186. The title row is always at least 40px tall (decision 235) so cards side by side line up, with or without a `center` view switch. |
| `Sortable` (`src/components/Sortable.tsx`) | A short settings-style list with a grip and up and down buttons on every row, saved straight away with a toast on failure | Used for Categories. For re-ordering in place (rows, cards) use `ReorderList` instead. |
| `ReorderList`, `ReorderStack` (`src/components/Reorder.tsx`) | Anything people may put in their own order: a list of rows, or a stack of cards | See below. Decision 187. |
| `QvList`, `QvRow` (`src/components/QvList.tsx`) | The app's list row: beside a preview, and in Home cards | See Lists and previews, and List rows in a card, below. |
| `SidePane` (`src/components/SidePane.tsx`) with `PreviewHost` (`src/components/PreviewHost.tsx`) | The preview beside any list: hero, stat band, sections, notes | A page passes a `PaneModel`; see `ProductQuickView.tsx` and Lists and previews below. Decision 257. |
| `LocalPager` (`src/components/LocalPager.tsx`) | The page buttons for a list inside a card, where the page is not kept in the address | The page buttons only (no range or Per page), below the list. The caller owns `page` and `pageSize` and slices its rows. Decision 195. |
| `OrderThumbStrip` (`src/components/OrderThumbStrip.tsx`) | The products of an order on its card: pictures, "N products", a hover card (mouse) and a press-and-hold bottom sheet (phone) listing each product's picture and name | Built on `Sheet` and `useCardPlacement`. It draws both on the page, not inside the card's link, and stops their clicks reaching the link. Decision 196. |
| `DataTable` (`src/components/DataTable.tsx`) | The one table layout: box, header and cell padding for every table; kinds `list`, `page` and `inline` | Never write a raw `<table>` or set cell padding elsewhere; add classes through `className` and change spacing with the `--dt-*` tokens. Decision 200. |
| `TableSelection` (`src/components/TableSelection.tsx`) with `DataTable selectable` | Selecting rows in a table or cards: box on the picture, slide-right select state, select-all in the first column title, and the selection toolbar | Use for any table that needs selecting; pass the actions to `SelectionBar` as children. Decision 201. |
| `Switch` (`src/components/Switch.tsx`) | An on/off setting that applies the moment it is flipped: a filter or view option (for example Hide delivered on the Orders Gantt) | A real `role="switch"` button: track, sliding knob, label and an optional count. No hover background or press shrink (the knob and track are the only feedback), which overrides the global button hover. Use a checkbox, not a switch, for a choice in a form that is saved with a button. Decision 216. |
| `OnOrderChip` (`src/components/OnOrderChip.tsx`) | The tag for a product that is low on stock but already on an In production or Shipped order: "On order · PO-…" ("Arriving" once shipped), linked to the order | Replaces the red Reorder tag on Catalogue and Inventory; the state itself comes from `loadOnOrder` (`src/lib/onOrder.ts`). Decision 218. |
| `StatTiles` / `StatTile` (`src/components/StatTile.tsx`) | The headline numbers of a page as a row of tiles: label, large figure, one line of context | Static (not buttons); 3 to 6 tiles; the Home tiles are the clickable version. Decision 204. |
| `RowMenu` (`src/components/RowMenu.tsx`) | The overflow menu at the end of a table row: the shared ellipsis (decision 272), listing the row's secondary actions as links with icons | The main action of a row stays a visible button (Break carton); everything else goes in the menu. Decision 199. |
| `SortSelect` (`src/components/SortSelect.tsx`) | The Sort menu at the right of a list's search row: a button in the search box's style ("Sort" and the current choice, with a chevron) that opens an app-drawn menu, in the row menu's look, grouped by column with both directions and the current one ticked. Never a browser select. Each choice is an address built on the server, so filters and page size are kept; what is typed in the search box is carried along. Decision 243. |
| `Carousel` (`src/components/Carousel.tsx`) | Cards in a row, about 2.5 across, that move one card at a time | Decisions 183, 184. |
| `Chip`, `StatusChip` | Small status and count labels | Same tones everywhere. |
| `FieldError`, `showFieldErrors` | Problems under a form field | Red text under the field, all at once, never a toast (decisions 107, 109). |
| `InlineEdit` | Editing a value in place on a detail card | Decision 127. |
| `ConfirmDialog` | Any confirmation | A modal, never inline. Optional second button. |
| `Sheet` | Side panels | |
| `LiveSearch` / `SearchRow` | The search box on a list | One per list (decision 159). |
| `DatePicker` | Dates | Controlled: `value`, `onChange`, `today`, `clearable`. |
| `FunLoader` | Every wait | Registry in `docs/Loading-Animations.md`. |
| `data-tip` | Hover help | Never `title=`; registry in `docs/Hover-States.md`. |
| Charts (`BarChart`, `LineChart`) | Any chart | Draw at real width with `useWidth`; place value labels with `placeLabels` (decisions 172, 173). |
| `UnsavedGuard` | Forms with several fields | Asks before leaving with typed changes. |

## Lists and previews (decisions 257 to 268)

The pattern for any page that lists things: a full table, and on a wide screen (1100px and up) a preview that docks beside a short version of that table. Catalogue, Inventory and Orders use it. **Consistency comes first: a new list copies this pattern; it does not get its own version of any part.**

### Parts

| Part | Use | Never |
|---|---|---|
| Full table | `DataTable kind="list"`; each row carries `data-qv={id}` and `tabIndex={0}` | A hand-built table |
| Side list | `QvList` with `QvRow` (`src/components/QvList.tsx`), inside `#viewroot` beside the table | Separate cards, or a second list component |
| Preview | `PreviewHost` with a `build` function that returns a `PaneModel` for `SidePane` | A page's own panel, drawer or layout |
| Filter and sort | Two `SortSelect`s under the search box, half the width each | Filter chips or column headings as the only control beside a preview |

### Row type (the same in the full table and the side list)

| Element | Style | Examples |
|---|---|---|
| Title | `--font`, 13.5px, semibold, ink. A linked title takes the link color, and that is the only difference | Product name, PO number |
| Line beneath, and anything beside the title | `--font`, 13px, regular, muted | SKU, supplier, date |
| Figure (every number column) | `--font`, 13.5px, semibold, ink, tabular numbers | MSRP, cartons, total, balance |
| Other text columns | 13.5px regular | Category, Supplier |
| Column headings | 11.5px semibold, capitals, muted | |

These are set once, in the "One type for every list row" block at the end of `globals.css`, for the tables and `QvList` together. A new list adds its table class to those selectors. No typewriter font for codes. Figures are ink, with one exception: a stock count at or under the safety level (today 1 carton or less) is red, in the full tables and the side list alike (`.lowstock` on a `QvRow` is set by its `low` prop). Money is never colored in a list; a figure's words carry its meaning ("$12.00 credit").

### Side list rows

One card with column headings and divided rows, all one height: a 34px picture, the title on one line (full name on hover only when cut), the line beneath, then the figure with its status chip under it.

| Page | Beside the title | Line beneath | Figure | Chip |
|---|---|---|---|---|
| Catalogue | | SKU | MSRP | Only Reorder, On order, Arriving or Archived |
| Inventory | | SKU | Cartons on hand | Only Reorder, On order or Arriving |
| Orders | Order date | Supplier | Balance | The order status |

Chips here are the short forms. The selected row has the sand tint; a low-stock row has the table's pink tint. No left bar or colored outline.

### Toolbar and paging beside a preview

- Search takes its own full-width row; filter and Sort share the row below.
- "Showing N of N" and "Per page" are hidden; the page buttons stay at the bottom.
- Page tabs and summary tiles that would push the list down are hidden.
- A filter offered beside a preview is also offered on the full view (chips), so closing the preview never leaves a hidden filter.

### The pane, top to bottom

1. Breadcrumb (page, then code) and close.
2. Hero, exactly 150px tall: picture if the thing has one, status chip, title on one line, a meta line (with category chips for products), and two buttons on the bottom edge: **View full details** (primary), then the one likely next action (New order, Track, Break carton). A next action that is not possible yet stays, disabled, with a tip saying why.
3. Stat band: four figures. It sits at the same height on every page.
4. Sections: a heading and a `PaneTable`. The first column heading starts above the row picture. An empty section says so in one line.

The pane is **read only**: no cards, hover actions or links in its rows. The ways out are the two buttons and a linked status chip. The same fact is always shown the same way everywhere (freight not recorded is the icon beside the order total, never a chip).

### Behavior

Click a row, or Enter or Space on it, to open; up and down arrows move through the side list; Escape closes (not while a dialog is open). A name link and the row's own buttons still do their own thing. Below 1100px the pane is the shared bottom `Sheet`. Data that changes while open (a carton opened) is read again: pass `version` to `PreviewHost`.

### Adding a list to this pattern

1. Table rows: `data-qv`, `tabIndex`, `aria-label`.
2. A `quickViewX` action and a `buildX` returning a `PaneModel`.
3. `QvList` / `QvRow` for the side list, with the same search attributes as the table rows.
4. Filter and Sort `SortSelect`s; add the table class to the row type selectors.
5. Run `node scripts/static-check.mjs`.

## Collapsible card

A card whose title row folds the body away. The chevron points down when open and right when closed; the whole title is the button. A closed card shows only its title row (and, if given, a short hint such as "3 open").

- **Props:** `id` (stable, unique, `area-name` such as `home-todo`), `heading` (the title; not called `title` because screens may not use that word as an attribute, see `docs/Hover-States.md`), `aside` (a link or control at the right of the title row), `asideOpenOnly` (hide `aside` while closed; use it for controls, not for links), `hint` (muted text beside the title while closed), `className`, `style`, `label`, `children`.
- **Remembered per browser** under `fs:card:<id>` (so a new device starts open). Until a person chooses, a card starts open, except a card pinned to Home, which starts folded to its one-line row (decision 246); every choice is saved as "open" or "closed".
- **The body stays mounted** while closed, so typed text, tabs and scroll inside it are kept.
- **Accessibility:** the title is a real button with `aria-expanded` and `aria-controls`; closed bodies are `hidden`, so they leave the tab order.
- **Where used:** Home (all in the sortable stack): Finishing soon (`home-finishing`), Due in 30 days (`home-due30`), Reorder soon (`home-reorder`, shows "N products" when closed), Daily summary (`home-summary`), To-do (`home-todo`). Cards on other screens stay as they are until asked.
- **Do not:** put a second toggle inside the card, collapse a card that holds an unsaved form, or invent another fold-away pattern.

## Stock counts in lists

Write a stock count with its unit through `stockLabel()` (`src/lib/stock.ts`): "1 ctn". The column is headed **In stock**. Today the unit is always cartons; a product may later be counted in units, so never print a bare number and never hard-code "ctn" in a screen.

## List rows in a card (decision 270)

A list of records inside a card uses the same `QvList` and `QvRow` as the list beside a preview, with `fit`. Do not build another row.

- **One type** for the title, the line beneath it and every figure, as in Lists and previews.
- **Two widths, by the list's own width:** 760px and up shows the full row (extra `cols`, then the figure, then Status); narrower shows the summary row (figure with its status under it). Under 440px the button takes its own line.
- **Headings always:** they name the columns, so rows carry values only ("$640.00", not "$640.00 total").
- **One button** at the end of the row where the list has an action, in both widths. `slot` holds the snooze clock, which takes no room until the row is hovered or focused, then slides in from the right edge as the figure and button ease left; `swipe` swipes to snooze on touch.
- **Links:** `href` makes the whole row follow the name. The name takes the link color in the full row only.
- **Red** (`low`, or a cell's `red`): stock at or under the safety level, or a date that has passed. Never money.

## Record pages (decision 271)

A record's own page is the side pane, grown. Build it from the same parts, never a copy of them.

- **Top:** `PaneCrumbs`, `PaneHero` (picture left, chip, title, small line, buttons) and `PaneStats`. A shared function describes the record for both (`productHeader` for products).
- **Tabs:** `SectionTabs`, sticky under the app bar, jumping to each section and opening it.
- **Sections:** `PageSection` with a stable `id`, in the pane and on the page. Open or closed is remembered per kind of page (`fs:sections:product`), never per record, and one kind never changes another.
- **Order:** Details first; then the working lists; trends, notes and files last.
- **Lists:** `QvList` / `QvRow` with `fit`.
- **Buttons:** one primary, the next ones secondary, the rest under `MoreMenu` (see Overflow menus).
- **Image controls** (add, replace, remove, paste) live on the Edit page only.

On a record page, sections are separated by a faint line (`--line` at half opacity) with 28px above it and 24px below (decision 273). The side pane keeps its tighter spacing.

The order page (decision 274) follows the same shape without a picture. Forms that add or change a row open in a pop-up (`FormDialog`), never inline, and a row's other actions are under its ellipsis. Keep dialogs outside collapsible sections.

## Overflow menus (decision 272)

Use `MoreMenu` (records and cards) or `RowMenu` (table rows). Do not build another.

- The trigger is three horizontal dots (`OverflowDots`, class `ovbtn`): no outline, no fill until hovered or open.
- Every item is an icon (`ButtonIcon`) and a label, with no fill. A destructive item is red text and icon, still with no fill.
- Supplier prices on the product page are the supplier card (`SupplierPriceCard`): unit cost large, margin and the margin choice below. Like that card, it lifts on hover and opens the supplier from anywhere outside its menu and button. The choice is always a secondary button: "Use for margin", or the same button disabled and labelled "Used for margin", never a chip.

## Home board: tiles that open cards, and pinning

On Home, the summary tiles are buttons (`HomeBoard`, decision 190). A tile opens its card under the row of tiles; the card is only there for the moment unless it is **pinned**. That card takes one slot (`home-peek`) in the sortable stack, so it has a drag handle too, and picking another tile replaces it in the same slot. Pinned cards keep their own place in the stack. Every tile-driven card is a `CollapsibleCard` whose `aside` holds `PanelActions` (the pin, and a close button while the card is unpinned), so the fold and the drag handle work the same pinned or not. A tile that needs action now uses tone `alert` (blush fill); use it only when something needs doing, and for one tile at a time. A tile whose `panel` is a card that is always on Home (the To-do tile, `home-todo`) opens nothing: it scrolls to that card. To add a tile: add it to `tiles` on the Home page and point its `panel` at a card in `panels`. Pins are remembered per browser under `fs:home-pins`.

## Reorderable lists and card stacks

`ReorderList` makes a list of items re-orderable; `ReorderStack` is the version for a page of cards whose order each person chooses. Every item shows a small **grip** (six dots). **Drag it** with a mouse, finger or pen, or **focus it and press the up and down arrow keys** (Home and End jump to the ends); a screen reader hears "moved to position 2 of 4". The dragged item lifts with a shadow, the others slide out of the way, and the page scrolls when you drag near its top or bottom.

- **The list does not save anything.** It reports the new order through `onReorder(ids)`; the caller saves it. Use `locked: true` on an item that must not move right now (a row being edited).
- **Side by side (decision 232):** `ReorderStack` takes `pairable` (card ids); a pairable card dropped on the left or right edge of another pairable card shares a row with it at equal height, dropped above or below it takes a full-width row. Only Home's optional pinned cards are pairable.
- **Cards:** put the card inside a `ReorderStack` item and `CollapsibleCard` shows the grip in its title row by itself (`useReorderHandle`). Home keeps its order in the browser (`fs:home-cards`); a card that was not there when the order was saved (or is hidden today) goes after the card it follows by default.
- **Tasks:** Open and On hold tasks use `ReorderList`; the order is shared by the workspace and saved in the database (`tasks.sort_order`, `reorder_tasks()`). New tasks go to the bottom. Completed tasks are not re-orderable.
- **Do not** build another drag-and-drop, and do not make rows draggable by their whole surface (buttons and fields inside must keep working).

## Brand (decisions 223 and 228)

The mark is the dog-shaped F (`LogoMark` in `src/components/Logo.tsx`). **In the product it is one muted colour** (it takes the colour of the text around it, with the eye and paw notch cut out); the full-colour version (green tile, paper body, kraft ear and parcel) is used only for the browser tab icon (`src/app/icon.svg`). Places: top of the side navigation (it replaces the old star tile: the mark, drawn by the `nav.tabs::before` rule in muted brown-grey with no tile, plus the serif "FetchSpress" text from `nav.tabs::after`; the wordmark slides and fades out when the navigation collapses and back in when it expands, leaving the mark alone; not shown on a phone), the sign-in and onboarding wordmark (`Wordmark`, Fraunces 600) and the small phone carton-photo page. The tile beside the workspace switcher in the top bar is the *workspace's* (its first letter), never the FetchSpress logo.

## Button hierarchy (decisions 220, 222 and 225)

There is one button component, `Button` (`src/components/Button.tsx`), with two variants. Everything that looks like a button uses it.

- **Secondary** (the default): green stroke, white fill, green text. Every ordinary button, including the one repeated on each record of a list (New Order / View Order on Reorder soon rows, Track on Orders, Break carton on Inventory), Cancel, Edit and Import.
- **Primary** (`variant="primary"`): filled green. The page's own top-level action: one per page, two or three at most (New order or New product in the page header, Save on a form, Record payment). Never repeated down a list.

Brown was tried for the repeated per-record action (decision 220) and dropped (decision 225): per-record buttons are secondary like all the others.

There is one size (40px tall, 8px 16px padding) everywhere, including table rows and cards, so every button matches. Options: `icon` (a trailing icon after the label; for a link that opens in a new tab use `<ArrowUpRight />` with `external`), `disabled` (greyed out, not clickable, with `tip` saying why, for example Track without a tracking URL: the same button, same trailing arrow, `aria-disabled`). A button with `href` is a link; without it, a real `<button>` (`type`, `onClick`, `buttonRef`).

Rows of a list share one fixed width for the action button so they line up down the list (`QvRow`'s `action`). Plain `<button>` elements not yet moved to `Button` still use the older grey default.

## Colour and containers (the Studio skin, decisions 188 and 189)

- **Two looks.** The app has a Studio look (default) and the earlier Classic look; a person switches in Workspace > Appearance (saved in the browser as `fs:look`, applied before the page draws). Studio rules live at the end of `globals.css` and are all scoped to `html:not([data-look="classic"])`; **any new Studio-only rule must keep that prefix**, and a new component must still look right in Classic (use the `:root` tokens).
- **Ground and accent.** Warm paper ground (`--bg`), white surface (`--surface`), sand (`--sand`, also `--accent-soft`), one moss accent (`--accent`). Headings are Fraunces (`--serif`); everything else is DM Sans; figures in tables stay tabular.
- **Every kind of container has its own treatment. Do not add a new tinted fill: pick the treatment that fits, or ask for a new one.**
  - **Open figures** (`.statrow` / `.stat`): serif numbers sitting straight on the page, divided by hairlines on wide screens, small raised cards on phones.
  - **White raised card** (`.card`, the default): white, large radius, soft shadow. Every card on Home is one, including Reorder soon and To-do (decision 194). Cards inside a card are flat sand-tinted with a hairline.
  - **Dark panel** (`.card.ai-panel`): AI-written content only (Daily summary). Inside it, insight cards are lifted dark tiles and the privacy note is dashed. Indigo (`--ai`) is reserved for AI content; on the dark panel it is the lighter lavender.
- Status labels (`.lbl-*`) are pills; buttons, chips and segmented controls are pills; fields and cards are rounded rectangles.
- Navigation: a pill-shaped current item on a sand fill beside the page (wide screens), a floating pill tab bar (phones).

### SnoozeButton (decision 248)
`src/components/SnoozeButton.tsx`. A quiet clock icon (`.snz`, shown on row hover/focus, before the row's button via `QvRow`'s `slot`) that opens the app-drawn `.rowmenu` of snooze lengths (last used first, remembered in `fs:snooze-days`); in its snoozed form it is an Unsnooze `Button`. On touch, `QvRow`'s `swipe` prop (`SwipeSnooze`) makes the row swipe left to snooze with the last length. `useToast` accepts an `action` (Undo). Used on Home's Reorder soon rows.

## Lists inside a record page (decision 275)

A section that needs search, sorting or a short preview uses `FoldList` (`src/components/FoldList.tsx`) around `QvRow`. It has its own search box, so two can sit on one page; the list screens still use `LiveSearch`.

## Show all N (decision 276)

A list that is shortened on purpose (the orders on a supplier page) ends with `ShowAll` (`src/components/ShowAll.tsx`):

- A text link under the list, left aligned: "Show all 7 orders". Always the total, then a plural noun.
- Opened, it reads "Show fewer". The page does not change; the list grows in place.
- Show the newest or most relevant 3. Nothing appears when everything already fits.
- Search and sorting, where the section has them, appear only once the list is open (a list that is never shortened shows them straight away).
- Do not write a "View all" button or link of your own.

## Search to pick (decision 276)

A box that searches as you type and lists results to tick uses `SearchField` (`src/components/SearchField.tsx`), which adds the close button and Esc.

## Switches that change one part of a page

A segmented switch for a graph (metric, period, freight) updates it in place: `<Link replace scroll={false}>`, with no `#anchor` in the address (decision 277).

## Dropdown menus stay on screen

The Sort menu lines up with its button's right edge, or with its left edge when that would run off the screen, and scrolls if it is taller than the screen.

## Adding documents

Use `FileDrop` (`src/components/FileDrop.tsx`): a dashed area with three centred rows: the button, then "or drag files here" (hidden on touch screens), then the allowed types (decision 279). While files upload, the loading animation takes the place of those rows inside the area (`busy`).
