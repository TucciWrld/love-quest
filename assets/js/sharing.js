/**
 * Love Quest — sharing.js
 * Link payload encoding, Web Share, clipboard, JSON import/export and the
 * downloadable result card. No network calls, no external libraries.
 */
(function () {
  'use strict';

  window.LQ = window.LQ || {};

  var enc = new TextEncoder();
  var dec = new TextDecoder();
  var MAX_CODE = 200000;
  var MAX_JSON = 600000;

  /* ------------------------------------------------------------------ */
  /* Base64url + optional deflate                                       */
  /* ------------------------------------------------------------------ */

  function bytesToB64url(bytes) {
    var s = '';
    var chunk = 0x8000;
    for (var i = 0; i < bytes.length; i += chunk) {
      s += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
    }
    return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }

  function b64urlToBytes(str) {
    var s = String(str).replace(/-/g, '+').replace(/_/g, '/');
    var pad = s.length % 4 ? new Array(5 - (s.length % 4)).join('=') : '';
    var bin = atob(s + pad);
    var out = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }

  async function deflate(bytes) {
    if (typeof CompressionStream === 'undefined') return null;
    try {
      var stream = new Blob([bytes]).stream().pipeThrough(new CompressionStream('deflate-raw'));
      var buf = await new Response(stream).arrayBuffer();
      return new Uint8Array(buf);
    } catch (e) { return null; }
  }

  async function inflate(bytes) {
    if (typeof DecompressionStream === 'undefined') return null;
    try {
      var stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
      var buf = await new Response(stream).arrayBuffer();
      return new Uint8Array(buf);
    } catch (e) { return null; }
  }

  /**
   * Compress + base64url a payload object.
   * Prefix p1 = plain JSON, p2 = deflate-raw. Async because compression is.
   * @returns {Promise<string>}
   */
  async function encodePayload(obj) {
    var json = JSON.stringify(obj);
    var raw = enc.encode(json);
    var zipped = await deflate(raw);
    if (zipped && zipped.length && zipped.length < raw.length - 4) {
      return 'p2.' + bytesToB64url(zipped);
    }
    return 'p1.' + bytesToB64url(raw);
  }

  /**
   * Decode a payload produced by encodePayload, with strict shape validation.
   * @returns {Promise<object>}
   */
  async function decodePayload(code) {
    if (typeof code !== 'string' || !code || code.length > MAX_CODE) {
      throw new Error('That invitation code is not valid.');
    }
    var clean = code.trim();
    // Tolerate a whole URL being pasted instead of just the code.
    var marker = clean.indexOf('quest=');
    if (marker !== -1) {
      clean = clean.slice(marker + 6);
    }
    clean = clean.split('&')[0].split('#')[0];
    var parts = clean.split('.');
    if (parts.length < 2) throw new Error('That invitation code is incomplete.');
    var version = parts.shift();
    var body = parts.join('.');
    var bytes;
    try { bytes = b64urlToBytes(body); } catch (e) { throw new Error('That invitation code is damaged.'); }
    if (version === 'p2') {
      var inflated = await inflate(bytes);
      if (!inflated) throw new Error('This browser could not unpack the invitation. Try Chrome, Safari or Firefox.');
      bytes = inflated;
    } else if (version !== 'p1') {
      throw new Error('Unknown invitation format.');
    }
    if (bytes.length > MAX_JSON) throw new Error('That invitation is too large.');
    var json;
    try { json = dec.decode(bytes); } catch (e) { throw new Error('That invitation code is damaged.'); }
    var obj;
    try { obj = JSON.parse(json); } catch (e) { throw new Error('That invitation code is damaged.'); }
    return validatePayload(obj);
  }

  /* ------------------------------------------------------------------ */
  /* Payload packing (short keys keep links short)                      */
  /* ------------------------------------------------------------------ */

  var TYPES = { mc: 1, tf: 1, yesno: 1, text: 1, emoji: 1 };
  var CATEGORIES = { romantic: 1, personality: 1, future: 1, funny: 1, deep: 1, custom: 1 };
  var UNSAFE_KEYS = { '__proto__': 1, 'constructor': 1, 'prototype': 1 };

  function str(value, max) {
    if (typeof value !== 'string') return '';
    return value.slice(0, max);
  }

  function plainAnswers(obj) {
    var out = {};
    if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return out;
    Object.keys(obj).slice(0, 120).forEach(function (key) {
      if (UNSAFE_KEYS[key] || key.length > 80) return;
      var value = obj[key];
      if (typeof value === 'string') out[key] = value.slice(0, 600);
      else if (typeof value === 'boolean') out[key] = value;
    });
    return out;
  }

  function packQuestion(q) {
    return {
      i: str(q.id, 80),
      c: CATEGORIES[q.category] ? q.category : 'custom',
      y: TYPES[q.type] ? q.type : 'mc',
      t: str(q.text, 300),
      o: (Array.isArray(q.options) ? q.options : []).slice(0, 12).map(function (o) {
        return { v: str(String(o.v), 80), l: str(o.label, 160), m: Array.isArray(o.sim) ? o.sim.slice(0, 6) : undefined };
      }),
      h: q.hint ? str(q.hint, 160) : undefined,
      s: q.subjective ? 1 : 0,
      w: Math.min(3, Math.max(1, Number(q.weight) || 1)),
      x: q.custom ? 1 : 0
    };
  }

  function unpackQuestion(p) {
    return {
      id: str(p.i, 80),
      category: CATEGORIES[p.c] ? p.c : 'custom',
      type: TYPES[p.y] ? p.y : 'mc',
      text: str(p.t, 300),
      options: (Array.isArray(p.o) ? p.o : []).slice(0, 12).map(function (o) {
        return { v: str(String(o.v), 80), label: str(o.l, 160), sim: Array.isArray(o.m) ? o.m.slice(0, 6) : [] };
      }),
      hint: str(p.h, 160),
      subjective: !!p.s,
      weight: Math.min(3, Math.max(1, Number(p.w) || 1)),
      custom: !!p.x
    };
  }

  function validatePayload(obj) {
    if (!obj || typeof obj !== 'object') throw new Error('This invitation is empty.');
    if (obj.v !== 1) throw new Error('This invitation was made with a newer version of Love Quest.');
    var type = obj.t;
    if (type !== 'instant' && type !== 'reply' && type !== 'result') {
      throw new Error('This invitation type is not supported.');
    }
    var q = obj.quest;
    if (!q || typeof q !== 'object') throw new Error('This invitation has no quest inside.');
    if (!Array.isArray(q.questions) || q.questions.length < 1 || q.questions.length > 60) {
      throw new Error('This invitation has an invalid question list.');
    }
    var questions = q.questions.map(unpackQuestion).filter(function (item) {
      return item.id && item.text && TYPES[item.type];
    });
    if (!questions.length) throw new Error('This invitation has no usable questions.');

    var payload = {
      v: 1,
      t: type,
      quest: {
        id: str(q.id, 80),
        title: str(q.title, 140) || 'A Love Quest',
        relationship: str(q.relationship, 30) || 'crush',
        category: CATEGORIES[q.category] ? q.category : 'custom',
        intro: str(q.intro, 600),
        by: str(q.by, 60),
        anonymous: !!q.anonymous,
        expiresAt: typeof q.expiresAt === 'number' ? q.expiresAt : null,
        createdAt: typeof q.createdAt === 'number' ? q.createdAt : null,
        questions: questions,
        answers: q.answers ? plainAnswers(q.answers) : null
      },
      partner: null
    };
    if (!payload.quest.id) throw new Error('This invitation is missing its quest id.');
    if (obj.partner && typeof obj.partner === 'object') {
      payload.partner = {
        name: str(obj.partner.name, 60) || 'Your partner',
        answers: plainAnswers(obj.partner.answers)
      };
    }
    return payload;
  }

  /* ------------------------------------------------------------------ */
  /* Links                                                              */
  /* ------------------------------------------------------------------ */

  function baseUrl() {
    var href = String(location.href || '');
    return href.split('#')[0].split('?')[0];
  }

  /**
   * Build the invitation URL. `mode` is 'instant' (creator answers included,
   * so the partner sees the result immediately) or 'private' (answers stay on
   * the creator's device; the partner sends a reply link back).
   */
  async function questLink(quest, mode) {
    var withAnswers = mode !== 'private';
    var payload = {
      v: 1,
      t: withAnswers ? 'instant' : 'reply',
      quest: {
        id: quest.id,
        title: quest.title,
        relationship: quest.relationship || 'crush',
        category: quest.category,
        intro: quest.intro || '',
        by: quest.anonymous ? '' : (quest.ownerName || ''),
        anonymous: !!quest.anonymous,
        expiresAt: quest.expiresAt || null,
        createdAt: quest.createdAt || null,
        questions: (quest.questions || []).map(packQuestion),
        answers: withAnswers ? plainAnswers(quest.answers) : null
      }
    };
    var code = await encodePayload(payload);
    return baseUrl() + '#/join?quest=' + code;
  }

  /** Partner answers -> link the creator opens to see the comparison. */
  async function replyLink(invite, partnerName, partnerAnswers) {
    var payload = {
      v: 1,
      t: 'reply',
      quest: {
        id: invite.quest.id,
        title: invite.quest.title,
        relationship: invite.quest.relationship || 'crush',
        category: invite.quest.category,
        intro: invite.quest.intro || '',
        by: invite.quest.by || '',
        anonymous: !!invite.quest.anonymous,
        expiresAt: invite.quest.expiresAt || null,
        createdAt: invite.quest.createdAt || null,
        questions: (invite.quest.questions || []).map(packQuestion),
        answers: null
      },
      partner: { name: partnerName, answers: plainAnswers(partnerAnswers) }
    };
    var code = await encodePayload(payload);
    return baseUrl() + '#/join?quest=' + code;
  }

  /** A finished result both people can open (both answer sets included). */
  async function resultLink(opts) {
    var payload = {
      v: 1,
      t: 'result',
      quest: {
        id: opts.questId,
        title: opts.title,
        relationship: opts.relationship || 'crush',
        category: opts.category,
        intro: '',
        by: opts.creatorName || '',
        anonymous: false,
        expiresAt: null,
        createdAt: null,
        questions: (opts.questions || []).map(packQuestion),
        answers: plainAnswers(opts.answersA)
      },
      partner: { name: opts.partnerName || 'Partner', answers: plainAnswers(opts.answersB) }
    };
    var code = await encodePayload(payload);
    return baseUrl() + '#/join?quest=' + code;
  }

  /* ------------------------------------------------------------------ */
  /* Clipboard + native share                                           */
  /* ------------------------------------------------------------------ */

  async function copy(text) {
    var value = String(text);
    try {
      if (navigator.clipboard && window.isSecureContext) {
        await navigator.clipboard.writeText(value);
        return true;
      }
    } catch (e) { /* fall through to the textarea trick */ }
    try {
      var area = document.createElement('textarea');
      area.value = value;
      area.setAttribute('readonly', '');
      area.style.position = 'fixed';
      area.style.top = '-1000px';
      area.style.opacity = '0';
      document.body.appendChild(area);
      area.select();
      var ok = document.execCommand('copy');
      document.body.removeChild(area);
      return ok;
    } catch (e) {
      return false;
    }
  }

  /** Native share sheet when available, clipboard otherwise. */
  async function shareLink(opts) {
    var url = opts.url || '';
    var data = { title: opts.title || 'Love Quest ❤️', text: opts.text || '', url: url };
    if (navigator.share && (!navigator.canShare || navigator.canShare(data))) {
      try {
        await navigator.share(data);
        return 'shared';
      } catch (e) {
        if (e && e.name === 'AbortError') return 'cancelled';
      }
    }
    var ok = await copy(url || opts.text || '');
    return ok ? 'copied' : 'failed';
  }

  /* ------------------------------------------------------------------ */
  /* JSON export / import                                               */
  /* ------------------------------------------------------------------ */

  function downloadBlob(blob, filename) {
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = filename || 'love-quest.json';
    document.body.appendChild(a);
    a.click();
    setTimeout(function () {
      URL.revokeObjectURL(url);
      a.remove();
    }, 1500);
  }

  function downloadJSON(obj, filename) {
    var blob = new Blob([JSON.stringify(obj, null, 2)], { type: 'application/json' });
    downloadBlob(blob, filename || 'love-quest-data.json');
  }

  function readFile(file) {
    return new Promise(function (resolve, reject) {
      if (!file) { reject(new Error('No file chosen.')); return; }
      if (file.size > 8 * 1024 * 1024) { reject(new Error('That file is too large (max 8 MB).')); return; }
      var reader = new FileReader();
      reader.onload = function () { resolve(String(reader.result || '')); };
      reader.onerror = function () { reject(new Error('Could not read that file.')); };
      reader.readAsText(file);
    });
  }

  /* ------------------------------------------------------------------ */
  /* Result card image (canvas, no dependencies)                        */
  /* ------------------------------------------------------------------ */

  function levelColor(overall) {
    if (overall >= 90) return ['#ff8fb1', '#ff4d6d'];
    if (overall >= 75) return ['#d8a5ff', '#a855f7'];
    if (overall >= 55) return ['#ffc4a3', '#f97362'];
    if (overall >= 35) return ['#a5d8ff', '#4f9cf9'];
    return ['#c9c2e8', '#7b6fa8'];
  }

  function roundRect(ctx, x, y, w, h, r) {
    var radius = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + radius, y);
    ctx.arcTo(x + w, y, x + w, y + h, radius);
    ctx.arcTo(x + w, y + h, x, y + h, radius);
    ctx.arcTo(x, y + h, x, y, radius);
    ctx.arcTo(x, y, x + w, y, radius);
    ctx.closePath();
  }

  function heart(ctx, x, y, size) {
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(size / 100, size / 100);
    ctx.beginPath();
    ctx.moveTo(0, 28);
    ctx.bezierCurveTo(-58, -12, -30, -56, 0, -26);
    ctx.bezierCurveTo(30, -56, 58, -12, 0, 28);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  /**
   * Draw a 1080x1350 share card. Returns a data URL.
   */
  function resultCard(result, comparison) {
    var W = 1080, H = 1350;
    var canvas = document.createElement('canvas');
    canvas.width = W;
    canvas.height = H;
    var ctx = canvas.getContext('2d');
    var colors = levelColor(comparison.overall);

    var bg = ctx.createLinearGradient(0, 0, W, H);
    bg.addColorStop(0, '#150a24');
    bg.addColorStop(0.5, '#2c0f3d');
    bg.addColorStop(1, '#4a1030');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, W, H);

    var glow = ctx.createRadialGradient(W * 0.75, H * 0.2, 40, W * 0.75, H * 0.2, 640);
    glow.addColorStop(0, 'rgba(255,90,150,0.38)');
    glow.addColorStop(1, 'rgba(255,90,150,0)');
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, W, H);

    ctx.globalAlpha = 0.12;
    ctx.fillStyle = '#ff9ec7';
    var hearts = [[90, 190, 54], [980, 340, 38], [140, 1080, 30], [930, 1120, 46], [520, 90, 26]];
    hearts.forEach(function (h) { heart(ctx, h[0], h[1], h[2]); });
    ctx.globalAlpha = 1;

    // Glass panel
    ctx.save();
    ctx.shadowColor = 'rgba(0,0,0,0.45)';
    ctx.shadowBlur = 60;
    ctx.shadowOffsetY = 20;
    ctx.fillStyle = 'rgba(255,255,255,0.075)';
    roundRect(ctx, 64, 96, W - 128, H - 210, 54);
    ctx.fill();
    ctx.restore();
    ctx.strokeStyle = 'rgba(255,255,255,0.18)';
    ctx.lineWidth = 3;
    roundRect(ctx, 64, 96, W - 128, H - 210, 54);
    ctx.stroke();

    ctx.textAlign = 'center';
    ctx.fillStyle = '#ffd7e6';
    ctx.font = '600 34px -apple-system, "Segoe UI", Roboto, sans-serif';
    ctx.fillText('❤️  L O V E   Q U E S T', W / 2, 196);

    ctx.fillStyle = '#ffffff';
    ctx.font = '700 52px Georgia, "Times New Roman", serif';
    var names = (result.creatorName || 'You') + '  +  ' + (result.partnerName || 'Partner');
    if (names.length > 30) ctx.font = '700 40px Georgia, serif';
    ctx.fillText(names, W / 2, 270);

    // Score ring
    var cx = W / 2, cy = 620, radius = 208;
    ctx.lineWidth = 30;
    ctx.strokeStyle = 'rgba(255,255,255,0.12)';
    ctx.beginPath();
    ctx.arc(cx, cy, radius, 0, Math.PI * 2);
    ctx.stroke();

    var arc = ctx.createLinearGradient(cx - radius, cy - radius, cx + radius, cy + radius);
    arc.addColorStop(0, colors[0]);
    arc.addColorStop(1, colors[1]);
    ctx.strokeStyle = arc;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.arc(cx, cy, radius, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * (comparison.overall / 100));
    ctx.stroke();

    ctx.fillStyle = '#ffffff';
    ctx.font = '700 150px -apple-system, "Segoe UI", Roboto, sans-serif';
    ctx.fillText(comparison.overall + '%', cx, cy + 28);
    ctx.fillStyle = '#ffc9dd';
    ctx.font = '600 30px -apple-system, "Segoe UI", Roboto, sans-serif';
    ctx.fillText('C O M P A T I B I L I T Y', cx, cy + 84);

    ctx.fillStyle = '#ffffff';
    ctx.font = '700 46px Georgia, serif';
    ctx.fillText(comparison.level.title + ' ' + comparison.level.emoji, W / 2, 940);

    ctx.fillStyle = 'rgba(255,255,255,0.8)';
    ctx.font = '500 28px -apple-system, "Segoe UI", Roboto, sans-serif';
    ctx.fillText(comparison.matchedCount + ' of ' + comparison.compared + ' answers matched', W / 2, 992);

    // Category dots
    var cats = ['romantic', 'personality', 'future', 'funny', 'deep'];
    var labels = { romantic: 'Romance', personality: 'Personality', future: 'Future', funny: 'Fun', deep: 'Depth' };
    var startX = 150;
    var step = (W - 300) / 4;
    cats.forEach(function (key, i) {
      var score = comparison.categories[key];
      var x = startX + step * i;
      ctx.fillStyle = 'rgba(255,255,255,0.1)';
      ctx.beginPath();
      ctx.arc(x, 1082, 27, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = colors[1];
      ctx.beginPath();
      ctx.arc(x, 1082, 27, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * ((score || 0) / 100));
      ctx.lineTo(x, 1082);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.72)';
      ctx.font = '600 20px -apple-system, "Segoe UI", Roboto, sans-serif';
      ctx.fillText(labels[key], x, 1134);
      ctx.fillStyle = '#ffffff';
      ctx.font = '700 22px -apple-system, "Segoe UI", Roboto, sans-serif';
      ctx.fillText(score == null ? '—' : score + '%', x, 1166);
    });

    ctx.fillStyle = 'rgba(255,255,255,0.5)';
    ctx.font = '500 20px -apple-system, "Segoe UI", Roboto, sans-serif';
    ctx.fillText('A playful answer comparison, not a scientific test.', W / 2, 1236);
    ctx.fillStyle = 'rgba(255,255,255,0.75)';
    ctx.font = '600 22px -apple-system, "Segoe UI", Roboto, sans-serif';
    ctx.fillText('make your own · love quest', W / 2, 1268);

    return canvas.toDataURL('image/png');
  }

  async function downloadResultImage(result, comparison) {
    var dataUrl = resultCard(result, comparison);
    var a = document.createElement('a');
    a.href = dataUrl;
    a.download = 'love-quest-' + (comparison.overall || 0) + 'pct.png';
    document.body.appendChild(a);
    a.click();
    a.remove();
  }

  function resultSummaryText(result, comparison) {
    return [
      'LOVE QUEST ❤️',
      (result.creatorName || 'Someone') + ' + ' + (result.partnerName || 'Partner') + ' = ' + comparison.overall + '% compatibility',
      comparison.level.title + ' ' + comparison.level.emoji,
      comparison.matchedCount + '/' + comparison.compared + ' answers matched',
      'Strongest: ' + (comparison.strongest ? comparison.strongest.label + ' (' + comparison.strongest.score + '%)' : '—')
    ].join('\n');
  }

  LQ.share = {
    encodePayload: encodePayload,
    decodePayload: decodePayload,
    questLink: questLink,
    replyLink: replyLink,
    resultLink: resultLink,
    packQuestion: packQuestion,
    unpackQuestion: unpackQuestion,
    copy: copy,
    shareLink: shareLink,
    downloadBlob: downloadBlob,
    downloadJSON: downloadJSON,
    readFile: readFile,
    resultCard: resultCard,
    downloadResultImage: downloadResultImage,
    resultSummaryText: resultSummaryText,
    baseUrl: baseUrl
  };
})();
