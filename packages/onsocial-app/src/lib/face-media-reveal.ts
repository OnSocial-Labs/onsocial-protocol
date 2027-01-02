/**
 * Reveal a decoded portfolio hero before hydration.
 *
 * This runs from the document bootstrap, not from a React `<script>` in the
 * face. A script rendered by a component is ignored on client navigations and
 * Next logs that it will never execute.
 */
export const faceMediaRevealScript = `(function(){
  var root = document.documentElement;
  if (root.getAttribute('data-face-media-boot') === '1') return;
  root.setAttribute('data-face-media-boot', '1');
  var watched = typeof WeakSet === 'function' ? new WeakSet() : null;
  function reveal(frame) {
    if (!frame || (watched && watched.has(frame))) return;
    if (watched) watched.add(frame);
    var hero = frame.querySelector('.portfolio-profile-banner, .portfolio-avatar-cover');
    var avatar = frame.querySelector('.portfolio-avatar img');
    function ok(el) { return !el || (el.complete && el.naturalWidth > 0); }
    function sync() {
      if (hero && hero.complete && hero.naturalWidth > 0) hero.classList.add('is-decoded');
      if (ok(hero) && ok(avatar)) frame.setAttribute('data-face-media', 'ready');
    }
    if (hero && !hero.complete) {
      hero.addEventListener('load', sync, { once: true });
      hero.addEventListener('error', sync, { once: true });
    }
    if (avatar && !avatar.complete) {
      avatar.addEventListener('load', sync, { once: true });
      avatar.addEventListener('error', sync, { once: true });
    }
    sync();
  }
  function scan(node) {
    if (!node || node.nodeType !== 1) return;
    if (node.matches && node.matches('.portfolio-frame[data-page-account]')) reveal(node);
    if (!node.querySelectorAll) return;
    var frames = node.querySelectorAll('.portfolio-frame[data-page-account]');
    for (var i = 0; i < frames.length; i++) reveal(frames[i]);
  }
  scan(root);
  new MutationObserver(function(records) {
    for (var i = 0; i < records.length; i++) {
      var added = records[i].addedNodes;
      for (var j = 0; j < added.length; j++) scan(added[j]);
    }
  }).observe(root, { childList: true, subtree: true });
})();`;
