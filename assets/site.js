/* ==========================================================================
   erin-morris.com — page behaviour
   --------------------------------------------------------------------------
   On the Images page this builds the column of paintings from works.js and
   shows a painting large when it's clicked (the "zoom"). You shouldn't need
   to change anything here: the list of paintings lives in works.js and the
   look lives in style.css.
   ========================================================================== */
(function () {
  'use strict';

  // How many paintings at the top of the page load straight away. The others
  // load as you scroll towards them.
  var LOAD_RIGHT_AWAY = 2;

  // Must match the unit in style.css (1.44% of the window height).
  var UNIT_VH = 1.44;

  // Ignore scrolling for this long after a painting is opened, so the end of
  // a trackpad swipe doesn't close it again straight away.
  var SCROLL_GRACE_MS = 450;

  // The traffic at the bottom of the Images page moves one character at a
  // time. This is the pause between steps, in thousandths of a second:
  // bigger is slower (90 crosses the picture in about 20 seconds).
  var TRAFFIC_STEP_MS = 200;

  // Which way the traffic drives: 'right' or 'left'.
  var TRAFFIC_DIRECTION = 'right';

  prettyLinks();
  driveTraffic();

  var feed = document.getElementById('feed');
  if (!feed) return; // not the Images page

  var works = (Array.isArray(window.WORKS) ? window.WORKS : []).filter(isUsable);
  var zoom = document.getElementById('zoom');
  var zoomImage = zoom && zoom.querySelector('.zoom-image');
  var zoomCaption = zoom && zoom.querySelector('.zoom-caption');
  var buttons = [];
  var current = -1;
  var openedAt = 0;
  var usingKeyboard = false; // was the last thing pressed a key (not a finger or mouse)?

  buildFeed();
  setUpZoom();
  showPreviewNote();
  goToHash();

  // ---- The column of paintings --------------------------------------------

  function isUsable(work) {
    return work && work.images && work.images.length && work.width > 0 && work.height > 0;
  }

  function buildFeed() {
    if (!works.length) {
      feed.innerHTML = '<p class="feed-empty">No paintings to show yet. ' +
        '(The list of paintings is in works.js.)</p>';
      return;
    }
    var fragment = document.createDocumentFragment();
    works.forEach(function (work, index) {
      var figure = document.createElement('figure');
      figure.className = 'work';
      if (work.slug) figure.id = work.slug;
      figure.style.setProperty('--scale', String(Number(work.scale) || 50));
      figure.style.setProperty('--ratio', (work.width / work.height).toFixed(5));

      var button = document.createElement('button');
      button.type = 'button';
      button.className = 'work-open';
      button.setAttribute('aria-haspopup', 'dialog');

      var img = document.createElement('img');
      img.alt = altText(work);
      img.width = work.width;
      img.height = work.height;
      img.decoding = 'async';
      var lazy = index >= LOAD_RIGHT_AWAY;
      if (lazy) img.loading = 'lazy';
      else img.setAttribute('fetchpriority', 'high');
      // sizes must be set before srcset and src, so the browser picks the
      // right file the first time.
      img.sizes = feedSizes(work, lazy);
      img.srcset = srcset(work);
      img.src = fallback(work).src;
      img.addEventListener('load', function () {
        img.classList.add('is-loaded');
      });

      button.appendChild(img);
      button.addEventListener('click', function () {
        openZoom(index);
      });
      button.addEventListener('blur', function () {
        button.classList.remove('quiet-focus');
      });

      // Plain text here (it's hidden, but its space keeps the gaps between
      // paintings exactly as on Cargo). The zoom shows it in two parts.
      var caption = document.createElement('figcaption');
      caption.textContent = work.caption || work.title || '';

      figure.appendChild(button);
      figure.appendChild(caption);
      fragment.appendChild(figure);
      buttons.push(button);
    });
    feed.textContent = '';
    feed.appendChild(fragment);
  }

  // "file-800.jpg 800w, file-1400.jpg 1400w, ...": every size of the picture,
  // so each screen downloads the smallest one that is still sharp on it.
  function srcset(work) {
    return work.images.map(function (image) {
      return encodeURI(image.src) + ' ' + image.w + 'w';
    }).join(', ');
  }

  // How wide the painting will be on screen, so the browser can choose a file
  // before the page is laid out. For paintings further down the page, "auto"
  // lets browsers that support it measure the real width instead (browsers
  // only allow that for pictures that load as you scroll).
  function feedSizes(work, lazy) {
    var ratio = work.width / work.height;
    var widest = (Number(work.scale) * UNIT_VH * ratio).toFixed(2);
    var estimate = '(orientation: portrait) 100vw, (max-width: 768px) 100vw, min(' + widest + 'vh, 100vw)';
    return lazy ? 'auto, ' + estimate : estimate;
  }

  function fallback(work) {
    var pick = work.images[0];
    work.images.forEach(function (image) {
      if (Math.abs(image.w - 1400) < Math.abs(pick.w - 1400)) pick = image;
    });
    return pick;
  }

  function largest(work) {
    return work.images[work.images.length - 1];
  }

  // What a screen reader says, and what search engines read.
  // The zoom's caption. It follows three rules, in this order:
  //  1. If the whole caption fits on one line, it's one line.
  //  2. If not, but the title fits on one line, it breaks right after the
  //     title: "Title," on the first line, "2025, 16" x 12"" on the next.
  //  3. If the title alone needs more than one line, the caption is left as
  //     plain text and the browser evens out the length of its lines.
  // It's worked out again whenever the window changes size.
  function fillCaption(element, work) {
    var text = work.caption || work.title || '';
    var title = work.title || '';
    element.className = 'zoom-caption';
    element.textContent = text;
    if (!title || text.indexOf(title) !== 0 || text.length === title.length) return;

    // Two parts that each stay in one piece (style.css: .caption-part).
    var details = text.slice(title.length).replace(/^\s*,\s*/, '');
    var first = document.createElement('span');
    var second = document.createElement('span');
    first.className = second.className = 'caption-part';
    first.textContent = title + ',';
    second.textContent = details;
    element.textContent = '';
    element.appendChild(first);
    element.appendChild(document.createTextNode(' '));
    element.appendChild(second);

    // Rule 3: the title itself wraps, so go back to plain, balanced text.
    var lineHeight = parseFloat(getComputedStyle(element).lineHeight) || 16;
    if (first.getBoundingClientRect().height > lineHeight * 1.5) {
      element.textContent = text;
      element.className = 'zoom-caption is-balanced';
    }
  }

  function altText(work) {
    var text = work.title || '';
    if (work.year) text += ', ' + work.year;
    var details = [work.medium, work.size].filter(Boolean).join(', ');
    return details ? text + '. ' + details : text;
  }

  // ---- Zoom ------------------------------------------------------------------

  function setUpZoom() {
    if (!zoom || !zoomImage) return;
    // Closing the zoom puts focus back on the painting, so keyboard and
    // screen-reader users keep their place. Only keyboard users need to see a
    // ring around it; after a tap or click it would just look odd.
    document.addEventListener('keydown', function () { usingKeyboard = true; }, true);
    document.addEventListener('pointerdown', function () { usingKeyboard = false; }, true);
    zoom.addEventListener('click', closeZoom);
    zoom.addEventListener('wheel', closeOnScroll, { passive: true });
    zoom.addEventListener('touchmove', closeOnScroll, { passive: true });
    zoomImage.addEventListener('load', function () {
      zoomImage.style.backgroundImage = 'none';
    });
    document.addEventListener('keydown', function (event) {
      if (current < 0) return;
      if (event.key === 'Escape' || event.key === 'Enter') {
        event.preventDefault();
        closeZoom();
      } else if (event.key === 'ArrowRight' || event.key === 'ArrowDown') {
        event.preventDefault();
        showWork(Math.min(current + 1, works.length - 1));
      } else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') {
        event.preventDefault();
        showWork(Math.max(current - 1, 0));
      } else if (event.key === 'Tab') {
        event.preventDefault(); // keep keyboard focus inside the zoom
      }
    });
    window.addEventListener('resize', function () {
      if (current < 0) return;
      fillCaption(zoomCaption, works[current]);
      placeZoomImage(works[current]);
    });
  }

  function openZoom(index) {
    openedAt = Date.now();
    zoom.hidden = false;
    document.body.classList.add('zoom-open');
    showWork(index);
    zoom.focus({ preventScroll: true });
  }

  function showWork(index) {
    if (index === current && !zoom.hidden && zoomImage.getAttribute('src')) return;
    current = index;
    var work = works[index];
    var feedImage = buttons[index] && buttons[index].querySelector('img');
    fillCaption(zoomCaption, work); // first, so the picture can make room for it
    var box = placeZoomImage(work);
    // While the large file loads, show the one already on the page.
    var shown = feedImage && feedImage.currentSrc;
    zoomImage.style.backgroundImage = shown ? 'url("' + shown.replace(/"/g, '%22') + '")' : 'none';
    zoomImage.style.backgroundSize = '100% 100%';
    zoomImage.alt = altText(work);
    zoomImage.sizes = Math.ceil(box.width) + 'px';
    zoomImage.srcset = srcset(work);
    zoomImage.src = largest(work).src;
    zoom.setAttribute('aria-label', work.title || 'Painting');
    if (work.slug && window.history && history.replaceState) {
      history.replaceState(null, '', '#' + work.slug);
    }
  }

  // The painting as large as the window allows, with room for the caption.
  function placeZoomImage(work) {
    var unit = unitInPixels();
    var side = Math.max(10, unit);
    var top = unit;
    // Room for a one-line caption, plus more if this caption needs extra lines.
    var lineHeight = parseFloat(getComputedStyle(zoomCaption).lineHeight) || 0;
    var extraLines = Math.max(0, zoomCaption.offsetHeight - lineHeight - 1);
    var bottom = Math.max(42, 4.5 * unit) + extraLines;
    var roomW = window.innerWidth - 2 * side;
    var roomH = window.innerHeight - top - bottom;
    var ratio = work.width / work.height;
    var width = Math.max(1, Math.min(roomW, roomH * ratio));
    var height = width / ratio;
    zoomImage.style.width = width + 'px';
    zoomImage.style.height = height + 'px';
    zoomImage.style.left = (window.innerWidth - width) / 2 + 'px';
    zoomImage.style.top = top + (roomH - height) / 2 + 'px';
    return { width: width, height: height };
  }

  function closeOnScroll() {
    if (Date.now() - openedAt > SCROLL_GRACE_MS) closeZoom();
  }

  function closeZoom() {
    if (current < 0) return;
    var index = current;
    current = -1;
    zoom.hidden = true;
    document.body.classList.remove('zoom-open');
    zoomImage.removeAttribute('srcset');
    zoomImage.removeAttribute('src');
    var button = buttons[index];
    if (button) {
      button.classList.toggle('quiet-focus', !usingKeyboard); // style.css: no ring
      button.focus({ preventScroll: true });
      var rect = button.getBoundingClientRect();
      if (rect.bottom < 0 || rect.top > window.innerHeight) {
        button.closest('figure').scrollIntoView({ block: 'center' });
      }
    }
  }

  function unitInPixels() {
    var probe = document.createElement('div');
    probe.style.cssText = 'position:absolute;visibility:hidden;width:var(--u);height:0';
    document.body.appendChild(probe);
    var px = probe.getBoundingClientRect().width;
    probe.remove();
    return px || window.innerHeight * UNIT_VH / 100;
  }

  // ---- Small things ----------------------------------------------------------

  // Opening the page with #a-painting-name at the end of the address jumps to
  // that painting (the zoom adds that to the address, so links can be shared).
  function goToHash() {
    var id = decodeURIComponent((location.hash || '').slice(1));
    if (!id) return;
    var target = document.getElementById(id);
    if (target && target.classList.contains('work')) {
      target.scrollIntoView({ block: 'center' });
    }
  }

  // A reminder, only while the pictures still come from Cargo.
  function showPreviewNote() {
    var fromCargo = works.some(function (work) {
      return /^https?:\/\/freight\.cargo\.site\//.test(largest(work).src);
    });
    if (!fromCargo) return;
    var note = document.createElement('p');
    note.setAttribute('role', 'note');
    note.style.cssText = 'position:fixed;right:10px;bottom:10px;z-index:50;max-width:22em;margin:0;' +
      'padding:8px 10px;background:#fffbe6;border:1px solid #e8c25a;font-size:12px;line-height:1.35;color:#333';
    note.textContent = 'Preview: these pictures are still loaded from Cargo. Run ' +
      '"move-pictures-from-cargo.html" (in the tools folder) to copy them into this ' +
      'website before you cancel Cargo.';
    document.body.appendChild(note);
  }

  // The traffic: think of the picture as a grid of letters. Every step, each
  // spot in the grid takes the character of its neighbour, so the cars move
  // one whole character at a time instead of sliding. Without JavaScript the
  // picture simply stands still.
  function driveTraffic() {
    var art = document.querySelector('.traffic-art');
    if (!art) return;

    // The picture as rows of single characters, all padded to the same length.
    var rows = art.textContent.replace(/\n+$/, '').split('\n').map(function (line) {
      return Array.from(line);
    });
    var width = Math.max.apply(null, rows.map(function (row) { return row.length; }));
    rows.forEach(function (row) {
      while (row.length < width) row.push(' ');
    });

    var reduceMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)');
    var columns = width;
    var step = 0;
    var lastStep = 0;
    var onScreen = true;

    // How many characters fit across the window (plus one spare).
    function measure() {
      var probe = document.createElement('span');
      probe.textContent = new Array(101).join('x');
      probe.style.cssText = 'position:absolute;visibility:hidden';
      art.appendChild(probe);
      var charWidth = probe.getBoundingClientRect().width / 100 || 8;
      art.removeChild(probe);
      columns = Math.ceil(art.parentNode.clientWidth / charWidth) + 1;
    }

    // Writes the whole grid for the current step. The picture repeats, so it
    // loops without a gap.
    function draw() {
      var shift = TRAFFIC_DIRECTION === 'left' ? step : width - step;
      art.textContent = rows.map(function (row) {
        var line = '';
        for (var column = 0; column < columns; column++) {
          line += row[(column + shift) % width];
        }
        return line;
      }).join('\n');
    }

    function tick(now) {
      window.requestAnimationFrame(tick);
      if (!onScreen || document.body.classList.contains('zoom-open')) return;
      if (reduceMotion && reduceMotion.matches) return;
      if (now - lastStep < TRAFFIC_STEP_MS) return;
      // Keep an even pace, but don't race to catch up after a pause.
      lastStep = now - lastStep > TRAFFIC_STEP_MS * 4 ? now : lastStep + TRAFFIC_STEP_MS;
      step = (step + 1) % width;
      draw();
    }

    measure();
    draw();
    window.addEventListener('resize', function () {
      measure();
      draw();
    });
    // Rest while the traffic is scrolled out of view.
    if ('IntersectionObserver' in window) {
      new IntersectionObserver(function (entries) {
        onScreen = entries[0].isIntersecting;
      }).observe(art);
    }
    window.requestAnimationFrame(tick);
  }

  // Links are written as "cv.html" and "index.html" so the site also works
  // when you open the files straight from your computer. On the real website
  // they become the tidier "/cv" and "/".
  function prettyLinks() {
    if (location.protocol === 'file:') return;
    var links = document.querySelectorAll('a[href]');
    for (var i = 0; i < links.length; i++) {
      var href = links[i].getAttribute('href');
      if (/^[a-z0-9-]+\.html(#.*)?$/i.test(href)) {
        links[i].setAttribute('href', '/' + href.replace(/^index\.html/i, '').replace(/\.html/i, ''));
      }
    }
  }
})();
