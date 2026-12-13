# journal tile UI and hardened viewer conventions

in supporting solstone app releases, every journal tile runs inside a hardened offline native WebView across mac, ios (including Apple Lockdown Mode), android, linux, and windows.

## hardened runtime limits

- **no network:** outbound `fetch`, `XHR`, `WebSocket`, `EventSource`, and external `<script>`, `<link>`, `<img>`, or `@font-face` URLs are blocked. inline or package every asset locally with leading-slash ASCII `[A-Za-z0-9/._~-]` paths (`1..=512` bytes, no trailing `/` except `/`) and zero query strings.
- **package limits (on tiles-enabled journal releases):** at most `128` files, `1 MiB` per file, `1 MiB` manifest, and `4 MiB` total counted across every resource path (enforced identically for `.tile` upload, ATProto import, MCP `edit_tile`, and `web-tiles` `tile-kit --profile locked --strict`).
- **Apple Lockdown Mode safe:** avoid WebAssembly, Web Workers, `localStorage`, `sessionStorage`, `IndexedDB`, Cache Storage, WebGL, `eval`, `new Function`, JIT-dependent validators, and external `@font-face` (use system font stacks).
- **DOM safety:** render every journal string via `textContent` and DOM constructors. never use `innerHTML`, `outerHTML`, or `insertAdjacentHTML`.
- **validate strictly:** run `web-tiles` `tile-kit validate <dir> --profile locked --strict` and fix every error and warning before packing.

## visual and layout guidance

- **icon for home cards in the solstone app:** include a raster `128x128` PNG at `/icon.png` (`purpose: "any"`, recommended `<= 256 KiB` and `<= 1024 px`, enforced by `web-tiles` `--profile locked`). SVG-only icons fall back to a letter chip on home cards in the solstone app.
- **no fake window chrome:** the solstone app draws its own top bar and close control outside the tile. start straight into content.
- **responsive sizing:** verify cleanly at mobile width (`390px`), tablet split-pane (`600-768px`), and desktop window (`900px+`), supporting both light and dark `prefers-color-scheme`.
- **palette:** warm parchment light surfaces (`#f6f2ea` and `#fffdf9`) with warm dark surfaces (`#171512` and `#211e1a`), clear contrast, and restrained typography.

## honest data presentation

- **missing is not zero:** keep absent days or missing readings visibly distinct from a measured `0` (for example `"steps missing"` versus `"0 steps"`).
- **coverage badges:** surface `coverage` (`partial`, `lower_bound`, `no_data`) and row `truncated: true` honestly using plain labels (`partial`, `at least`, `no data`, `truncated`) so owners never mistake an incomplete scan for a complete total.
- **explicit navigation:** trigger `api.openRecord(handle)` only inside a direct click or tap handler, and handle `not_available` gracefully.
- **sample transparency:** when the dual-use William fallback is active outside the solstone app, keep the fictional sample label visible across all views.
