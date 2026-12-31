type ChromeFlag = readonly [flag: string, selector: string];

/** Only this screen's own column. A sheet or screen nested in it has its own. */
const own = (selector: string) => `@ ${selector}`;

/** Page-wide chrome state, written to `body` as `data-os-chrome`. `html` gets frame, screen, and sheet. */
export const OS_CHROME_ROOT_FLAGS: readonly ChromeFlag[] = [
  ['frame', '.portfolio-frame'],
  ['screen', '.os-app-screen'],
  ['sheet', '.glass-sheet-root'],
  [
    'dock-post',
    ".glass-sheet-root[data-keep-dock='true']:not(.post-thread-sheet-parked) .post-thread-sheet-panel",
  ],
  ['dock-slide', "[data-os-slide-over='true'][data-keep-dock='true']"],
  [
    'dock-drop',
    ".glass-sheet-root[data-keep-dock='true']:not(.post-thread-sheet-parked) .drop-sheet-panel",
  ],
  [
    'slide-hides-dock',
    "[data-os-slide-over='true']:not([data-keep-dock='true']):not([data-feed-session='covered'] *)",
  ],
  [
    'viewport-slide',
    ".os-slide-over[data-viewport='true']:not([data-keep-dock='true']):not([data-feed-session='covered'] *)",
  ],
  [
    'sheet-hides-dock',
    ".glass-sheet-root:not([data-keep-dock='true']):not(.post-thread-sheet-parked):not([data-feed-session='covered'] *)",
  ],
  ['launcher', '.os-launcher-root'],
  ['wallet-popup', ".hot-connector-popup:not([style*='display: none'])"],
  [
    'dock-slide-live',
    "[data-os-slide-over='true'][data-keep-dock='true']:not(.is-closing):not(.is-covered):not(.is-yielded)",
  ],
  ['photo-thread', '.feed-photo-slide--thread'],
  ['face-thread', '.feed-face-thread'],
  ['dock-mood', ".portfolio-summon-dock[data-mood]:not([data-mood='glass'])"],
  ['dock-glass', ".portfolio-summon-dock[data-mood='glass']"],
  [
    'sheet-visible',
    '.glass-sheet-root.is-visible:not(.post-thread-sheet-parked)',
  ],
];

/** Root flags that `html` also carries. */
export const OS_CHROME_HTML_FLAGS: readonly string[] = [
  'frame',
  'screen',
  'sheet',
];

/** Screen chrome state, written to each host class as `data-os-chrome`. */
export const OS_CHROME_HOST_FLAGS: Readonly<
  Record<string, readonly ChromeFlag[]>
> = {
  'os-app-screen': [
    ['market-toolbar', own('.market-listing-toolbar')],
    ['compact-hidden', own('.home-feed-compact-chrome.is-scroll-hidden')],
    ['about', '.portfolio-about'],
    ['dock-hidden', '> .portfolio-summon-dock.is-scroll-hidden'],
    ['door-stacked', '.ticket-door-page-actions.is-stacked'],
    ['rail', own('.os-app-chrome-rail')],
    ['activity-tabs', own('.notifications-activity-tabs')],
    ['compact', own('.home-feed-compact-chrome')],
    ['nav-row', own('.os-app-screen-nav-row')],
    ['writing-subject', own('.portfolio-writing-chrome-subject')],
    ['guild-filter', '.guild-feed-filter-pin'],
    ['dock', '> .portfolio-summon-dock'],
    ['collectibles', own('.collectibles-page')],
    ['guild-filter-pinned', '.guild-feed-filter-pin.is-pinned'],
    ['dock-keyboard', "> .portfolio-summon-dock[data-keyboard='open']"],
    ['collectibles-glass', own('.collectibles-chrome-glass')],
    ['search-tucked', own('.os-app-screen-header.is-search-tucked')],
    ['catch-up', '.thread-catch-up-panel'],
    [
      'drop-form-keyboard',
      ".drop-create-form[data-keyboard='open']:not(.hub-create-form)",
    ],
    [
      'create-form',
      ':is(.hub-create-form, .guild-create-form, .dao-create-form)',
    ],
    [
      'create-form-keyboard',
      ":is(.hub-create-form, .guild-create-form, .dao-create-form)[data-keyboard='open']",
    ],
  ],
  'os-app-screen-header': [
    ['market-toolbar', '.market-listing-toolbar'],
    ['discover-toolbar', '.discover-header-toolbar'],
  ],
  'glass-sheet-panel': [
    ['sheet-footer', '> .glass-sheet-footer:not(:empty)'],
    ['os-footer', '.os-sheet-footer'],
    ['endorse-toolbar', '.endorsement-focus-toolbar'],
  ],
  'portfolio-frame': [
    ['dock-keyboard', "> .portfolio-summon-dock[data-keyboard='open']"],
    ['child-slide', '> .os-slide-over'],
    ['child-launcher', '> .os-launcher-root'],
    ['child-sheet-live', '> .glass-sheet-root:not(.post-thread-sheet-parked)'],
    ['child-sheet', '> .glass-sheet-root'],
  ],
  'app-surface': [
    ['dock-keyboard', "> .portfolio-summon-dock[data-keyboard='open']"],
    ['child-slide', '> .os-slide-over'],
    ['child-launcher', '> .os-launcher-root'],
    ['child-slide-live', '> .os-slide-over:not(.is-yielded):not(.is-covered)'],
    ['child-sheet-live', '> .glass-sheet-root:not(.post-thread-sheet-parked)'],
    ['child-sheet', '> .glass-sheet-root'],
  ],
  frame: [
    ['dock-keyboard', "> .portfolio-summon-dock[data-keyboard='open']"],
    ['child-slide', '> .os-slide-over'],
    ['child-launcher', '> .os-launcher-root'],
    ['child-sheet-live', '> .glass-sheet-root:not(.post-thread-sheet-parked)'],
    ['child-sheet', '> .glass-sheet-root'],
  ],
  'os-app-screen-body': [
    ['home-feed', '.home-feed'],
    ['guild-thread', '.guild-thread-column'],
    ['orbit', '> .network-orbit-panel'],
  ],
  'os-slide-over': [
    ['face-cta', '.os-media-face-footer .post-card-scarce-cta'],
  ],
  'glass-sheet-root': [
    ['drop-panel', '.drop-sheet-panel'],
    ['post-panel', '.post-thread-sheet-panel'],
    ['editions-panel', '.held-editions-sheet-panel'],
  ],
  'os-app-screen-toolbar': [
    ['search', '.os-app-screen-search'],
    ['compact', '.home-feed-compact-chrome'],
    ['discover-tabs', '.discover-tab-bar'],
    ['rail', '.os-app-chrome-rail'],
    ['chip-bar', '.home-feed-chip-bar'],
    ['market-toolbar', '.market-listing-toolbar'],
    ['proposals-toolbar', '.dao-proposals-header-toolbar'],
    ['activity-tabs', '.notifications-activity-tabs'],
  ],
  'os-app-screen-heading': [
    ['omni-search', '.discover-omni-search'],
    ['search', '.os-app-screen-search'],
  ],
  'os-app-screen-nav-row': [['subtitle', '.os-app-screen-subtitle']],
  'guilds-page': [['guild-hero', '.guild-hero']],
  'portfolio-summon-dock': [['write-dock', '.os-write-dock']],
  'portfolio-summon': [['summon-back', '.portfolio-summon-back']],
  'protocol-face-pair': [
    ['sheet-live', '.glass-sheet-root:not(.post-thread-sheet-parked)'],
    [
      'slide-live',
      "[data-os-slide-over='true']:not(.is-yielded):not(.is-covered)",
    ],
  ],
};

export function osChromeFlagSelector(flag: string): string | undefined {
  for (const list of [
    OS_CHROME_ROOT_FLAGS,
    ...Object.values(OS_CHROME_HOST_FLAGS),
  ]) {
    const found = list.find(([name]) => name === flag);
    if (found) return found[1];
  }
  return undefined;
}

const OS_CHROME_WATCH =
  '.app-surface,.collectibles-chrome-glass,.collectibles-page,.dao-create-form,.dao-proposals-header-toolbar,.discover-header-toolbar,.discover-omni-search,.discover-tab-bar,.drop-create-form,.drop-sheet-panel,.endorsement-focus-toolbar,.feed-face-thread,.feed-photo-slide--thread,.frame,.glass-sheet-footer,.glass-sheet-panel,.glass-sheet-root,.guild-create-form,.guild-feed-filter-pin,.guild-hero,.guild-thread-column,.guilds-page,.held-editions-sheet-panel,.home-feed,.home-feed-chip-bar,.home-feed-compact-chrome,.hot-connector-popup,.hub-create-form,.market-listing-toolbar,.network-orbit-panel,.notifications-activity-tabs,.os-app-chrome-rail,.os-app-screen,.os-app-screen-body,.os-app-screen-header,.os-app-screen-heading,.os-app-screen-nav-row,.os-app-screen-search,.os-app-screen-subtitle,.os-app-screen-toolbar,.os-launcher-root,.os-media-face-footer,.os-sheet-footer,.os-slide-over,.os-write-dock,.portfolio-about,.portfolio-frame,.portfolio-summon,.portfolio-summon-back,.portfolio-summon-dock,.portfolio-writing-chrome-subject,.post-thread-sheet-panel,.protocol-face-pair,.thread-catch-up-panel,.ticket-door-page-actions,[data-os-slide-over]';

/**
 * Replaces page-wide `:has()` selectors. Runs before first paint and keeps
 * `data-os-chrome` in step with the elements that own each state.
 */
export const osChromeStateScript = `(function(){
  var doc = document;
  var html = doc.documentElement;
  if (html.hasAttribute('data-os-chrome-sync')) return;
  html.setAttribute('data-os-chrome-sync', '');
  var ROOT = ${JSON.stringify(OS_CHROME_ROOT_FLAGS)};
  var HTML = ${JSON.stringify(OS_CHROME_HTML_FLAGS)};
  var HOSTS = ${JSON.stringify(OS_CHROME_HOST_FLAGS)};
  var WATCH = ${JSON.stringify(OS_CHROME_WATCH)};
  var hostNames = Object.keys(HOSTS);
  var popups = new WeakSet();
  var popupObserver = new MutationObserver(function(){ sync(); });
  var watched = {};
  WATCH.split(',').forEach(function(w){ if (w.charAt(0) === '.') watched[w.slice(1)] = true; });
  var present = {};

  // A flag whose first class is nowhere on the page needs no search.
  function key(selector){
    var m = /^(?:[>@] )?\\.([\\w-]+)/.exec(selector);
    return m && watched[m[1]] ? m[1] : '';
  }
  ROOT.forEach(function(f){ f.push(key(f[1])); });
  hostNames.forEach(function(n){ HOSTS[n].forEach(function(f){ f.push(key(f[1])); }); });

  function write(el, flags){
    var next = flags.join(' ');
    var prev = el.getAttribute('data-os-chrome');
    if (next === (prev || '')) return;
    if (next) el.setAttribute('data-os-chrome', next);
    else el.removeAttribute('data-os-chrome');
  }

  function has(scope, selector){
    if (selector.charAt(0) === '>') {
      var child = selector.slice(2);
      for (var c = scope.firstElementChild; c; c = c.nextElementSibling) {
        if (c.matches(child)) return true;
      }
      return false;
    }
    if (selector.charAt(0) === '@') {
      var column = scope.firstElementChild;
      while (column && !column.classList.contains('os-app-screen-column')) column = column.nextElementSibling;
      if (!column) return false;
      var inner = selector.slice(2);
      var first = column.querySelector(inner);
      if (!first) return false;
      if (first.closest('.os-app-screen, .glass-sheet-root') === scope) return true;
      var all = column.querySelectorAll(inner);
      for (var m = 1; m < all.length; m++) {
        if (all[m].closest('.os-app-screen, .glass-sheet-root') === scope) return true;
      }
      return false;
    }
    return scope.querySelector(selector) !== null;
  }

  function sync(){
    var body = doc.body;
    if (!body) return;
    var nodes = body.querySelectorAll(WATCH);
    var hosts = [];
    present = {};
    for (var p = 0; p < nodes.length; p++) {
      var classes = nodes[p].classList;
      var isHost = false;
      for (var c = 0; c < classes.length; c++) {
        var cls = classes[c];
        if (watched[cls] !== true) continue;
        present[cls] = true;
        if (Object.prototype.hasOwnProperty.call(HOSTS, cls)) isHost = true;
      }
      if (isHost) hosts.push(nodes[p]);
    }
    var rootFlags = [];
    for (var i = 0; i < ROOT.length; i++) {
      var r = ROOT[i];
      if ((!r[2] || present[r[2]]) && has(body, r[1])) rootFlags.push(r[0]);
    }
    write(html, rootFlags.filter(function(flag){ return HTML.indexOf(flag) >= 0; }));
    write(body, rootFlags);
    for (var h = 0; h < hosts.length; h++) {
      var host = hosts[h];
      var flags = [];
      for (var n = 0; n < hostNames.length; n++) {
        var name = hostNames[n];
        if (!host.classList.contains(name)) continue;
        var list = HOSTS[name];
        for (var k = 0; k < list.length; k++) {
          var f = list[k];
          if (f[2] && !present[f[2]]) continue;
          if (flags.indexOf(f[0]) < 0 && has(host, f[1])) flags.push(f[0]);
        }
      }
      write(host, flags);
    }
    var popup = present['hot-connector-popup'] ? body.querySelector('.hot-connector-popup') : null;
    if (popup && !popups.has(popup)) {
      popups.add(popup);
      popupObserver.observe(popup, { attributes: true, attributeFilter: ['style'] });
    }
  }

  function touches(nodes){
    for (var i = 0; i < nodes.length; i++) {
      var node = nodes[i];
      if (node.nodeType !== 1) continue;
      if (node.matches(WATCH) || node.querySelector(WATCH)) return true;
    }
    return false;
  }

  function relevant(record){
    var target = record.target;
    if (record.type === 'childList') {
      if (target.nodeType === 1 && (target.classList.contains('glass-sheet-footer') || target.closest('.os-media-face-footer'))) return true;
      return touches(record.addedNodes) || touches(record.removedNodes);
    }
    if (record.attributeName !== 'class') return true;
    if (target.matches(WATCH)) return true;
    if (target.classList.contains('post-card-scarce-cta') && target.closest('.os-media-face-footer')) return true;
    var old = record.oldValue;
    if (!old) return false;
    var parts = old.split(/\\s+/);
    for (var i = 0; i < parts.length; i++) {
      if (watched[parts[i]] === true) return true;
      if (parts[i] === 'post-card-scarce-cta' && target.closest('.os-media-face-footer')) return true;
    }
    return false;
  }

  new MutationObserver(function(records){
    for (var i = 0; i < records.length; i++) {
      if (relevant(records[i])) { sync(); return; }
    }
  }).observe(html, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeOldValue: true,
    attributeFilter: ['class', 'data-keep-dock', 'data-os-slide-over', 'data-feed-session', 'data-viewport', 'data-mood', 'data-keyboard']
  });
  sync();
})();`;
