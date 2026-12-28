/* 海角网 HentaiPark 第三方站点插件（最小可用版）
 * 站点结构实测（2026-12-29）：Typecho，帖子 /archives/<id>/，
 * 分页 /page/<n>/，搜索 /search_contents/<关键词>/<页>/。
 * 首页有 JS 工作量证明验证：403 页面里 var c="..."，需找到 n 使
 * sha256(c + ":" + n) 以 "000" 开头，设 Cookie hjv=n 后再请求。
 */
(function () {
  'use strict';
  const HOME = 'https://www.hjw01.com';
  const text = node => Park.html.text(node);

  // 纯 JS SHA-256（仅用于解工作量证明，输入为 ASCII）
  function sha256(ascii) {
    function rr(v, a) { return (v >>> a) | (v << (32 - a)); }
    const maxWord = Math.pow(2, 32);
    let result = '';
    const words = [];
    const asciiBitLength = ascii.length * 8;
    let hash = sha256.h = sha256.h || [];
    const k = sha256.k = sha256.k || [];
    let primeCounter = k.length;
    const isComposite = {};
    for (let candidate = 2; primeCounter < 64; candidate++) {
      if (!isComposite[candidate]) {
        for (let i = 0; i < 313; i += candidate) isComposite[i] = candidate;
        hash[primeCounter] = (Math.pow(candidate, 0.5) * maxWord) | 0;
        k[primeCounter++] = (Math.pow(candidate, 1 / 3) * maxWord) | 0;
      }
    }
    ascii += '\x80';
    while (ascii.length % 64 - 56) ascii += '\x00';
    for (let i = 0; i < ascii.length; i++) {
      const j = ascii.charCodeAt(i);
      if (j >> 8) return '';
      words[i >> 2] |= j << ((3 - i) % 4) * 8;
    }
    words[words.length] = (asciiBitLength / maxWord) | 0;
    words[words.length] = asciiBitLength;
    for (let j = 0; j < words.length;) {
      const w = words.slice(j, j += 16);
      const oldHash = hash;
      hash = hash.slice(0, 8);
      for (let i = 0; i < 64; i++) {
        const w15 = w[i - 15], w2 = w[i - 2];
        const a = hash[0], e = hash[4];
        const temp1 = hash[7]
          + (rr(e, 6) ^ rr(e, 11) ^ rr(e, 25))
          + ((e & hash[5]) ^ ((~e) & hash[6]))
          + k[i]
          + (w[i] = (i < 16) ? w[i] : (
            w[i - 16]
            + (rr(w15, 7) ^ rr(w15, 18) ^ (w15 >>> 3))
            + w[i - 7]
            + (rr(w2, 17) ^ rr(w2, 19) ^ (w2 >>> 10))
          ) | 0);
        const temp2 = (rr(a, 2) ^ rr(a, 13) ^ rr(a, 22))
          + ((a & hash[1]) ^ (a & hash[2]) ^ (hash[1] & hash[2]));
        hash = [(temp1 + temp2) | 0].concat(hash);
        hash[4] = (hash[4] + temp1) | 0;
      }
      for (let i = 0; i < 8; i++) hash[i] = (hash[i] + oldHash[i]) | 0;
    }
    for (let i = 0; i < 8; i++) {
      for (let j = 3; j + 1; j--) {
        const b = (hash[i] >> (j * 8)) & 255;
        result += (b < 16 ? '0' : '') + b.toString(16);
      }
    }
    return result;
  }

  function pageValue(value) {
    const page = Number(value ?? 1);
    if (!Number.isSafeInteger(page) || page < 1 || page > 100000) throw Park.error('CONFIG', '访问受限');
    return page;
  }
  function idValue(value) {
    const id = String(value || '');
    if (!/^[1-9]\d{0,14}$/.test(id)) throw Park.error('NOT_FOUND', '内容不存在');
    return id;
  }
  function imageUrl(value) {
    try {
      if (!value) return '';
      const clean = String(value).replace(/`/g, '').trim();
      const url = new URL(clean, HOME);
      return Park.url.parse(url.href, HOME, [url.hostname])?.href || '';
    } catch (_) { return ''; }
  }
  function image(node) {
    if (!node) return '';
    for (const name of ['z-image-loader-url', 'x-bg-loader-url', 'data-src', 'data-original', 'src']) {
      const url = imageUrl(node.getAttribute(name));
      if (url && !/\/usr\/themes\//.test(url)) return url;
    }
    return '';
  }
  // 硬过滤：命中这些词的帖子不进连载聚合、也不进相关补齐列表
  const BLOCK_WORDS = ['乱伦', '母子', '父女', '姐弟', '兄妹', '亲姐', '亲妹',
    '亲妈', '亲儿子', '亲女儿', '丈母娘', '儿媳', '公公', '婆婆'];
  const blocked = title => BLOCK_WORDS.some(w => String(title || '').includes(w));
  const squash = s => String(s || '').replace(/[\s　]+/g, '');

  // 从标题提取系列名与集数。实测格式：
  // 「系列名 112 副标题」「系列名 10-11 副标题」「系列名 第3集 …」
  // 「系列名 百分之十一 …」；无集数时取空格前第一段作系列名。
  const CN_NUM = { 零: 0, 一: 1, 二: 2, 两: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9 };
  function cnNumber(s) {
    if (!s) return null;
    if (s === '十') return 10;
    const m = /^(?:([一二两三四五六七八九])?十)?([一二两三四五六七八九])?$/.exec(s);
    if (!m || (!m[1] && !m[2] && !s.includes('十'))) return null;
    return (m[1] ? CN_NUM[m[1]] * 10 : s.includes('十') ? 10 : 0) + (m[2] ? CN_NUM[m[2]] : 0);
  }
  function seriesOf(title) {
    const t = String(title || '').replace(/\s+/g, ' ').trim();
    let m = /^(.{2,}?)\s+(\d{1,4})(?:\s*[-~—]\s*\d{1,4})?(?=\s|$)/.exec(t);
    if (m) return { series: m[1].trim(), episode: Number(m[2]) };
    m = /^(.{2,}?)\s*第\s*(\d{1,4})\s*[集期话章回]/.exec(t);
    if (m) return { series: m[1].trim(), episode: Number(m[2]) };
    m = /^(.{2,}?)\s+百分之([零一二两三四五六七八九十]+)(?=\s|$)/.exec(t);
    if (m) return { series: m[1].trim(), episode: cnNumber(m[2]) };
    m = /^(\S{4,})\s+\S/.exec(t);
    if (m && !/^\d+$/.test(m[1])) return { series: m[1].trim(), episode: null };
    return null;
  }
  function episodeOf(title, series) {
    const info = seriesOf(title);
    if (info && squash(info.series) === squash(series)) return info.episode;
    return null;
  }

  function itemId(href) {
    try {
      const url = new URL(href, HOME);
      if (url.hostname !== 'www.hjw01.com' && url.hostname !== 'hjw01.com') return '';
      return /^\/archives\/([1-9]\d{0,14})\/?$/.exec(url.pathname)?.[1] || '';
    } catch (_) { return ''; }
  }

  Park.register({
    key: 'haijiao',
    name: '海角网',
    version: '0.1.2',
    minAppVersion: '0.13.6',
    type: 'article',
    category: 'feed',
    color: '#E5355F',
    language: 'zh',
    description: '海角网图文帖子，支持列表、搜索与视频',
    homepage: HOME,
    domains: ['hjw01.com'],
    network: { mode: 'native', vpnHint: true },
    imageDecrypt: { type: 'aes-cbc', key: 'f5d965df75336270', iv: '97b60394abc2fbe1' },
    media: { mode: 'native', scope: 'session', origin: HOME },
    linkPatterns: ['(?:www\\.)?hjw01\\.com/archives/([1-9]\\d{0,14})(?:/|$|[?#])'],
    idPattern: '^([1-9]\\d{0,14})$',
    defaultFeed: 'latest',
    feeds: [{ key: 'latest', label: '最新' }],

    async document(path) {
      const url = new URL(path, HOME).href;
      let res = await this.http.get(url, { timeout: 20000 });
      if (res.status === 403 && typeof res.body === 'string') {
        const challenge = /var c="([0-9a-fA-F]+)"/.exec(res.body)?.[1];
        if (challenge) {
          let n = 0;
          while (n < 50000000 && sha256(challenge + ':' + n).slice(0, 3) !== '000') n++;
          await this.cookies.set(HOME + '/', { hjv: String(n) });
          res = await this.http.get(url, { timeout: 20000 });
        }
      }
      this.http.ensureOk(res);
      return Park.html.parse(res.body);
    },

    cards(doc, page) {
      const items = [], seen = new Set();
      for (const card of doc.querySelectorAll('.xqbj-list-rows')) {
        const link = card.querySelector('a[href*="/archives/"]');
        const id = itemId(link?.getAttribute('href'));
        const title = (link?.getAttribute('title') || '').trim()
          || text(card.querySelector('.xqbj-list-rows-image-title h3, .xqbj-list-rows-image-title'));
        if (!id || !title || seen.has(id)) continue;
        seen.add(id);
        const author = text(card.querySelector('.blogger-name-text'));
        items.push({
          id, title,
          cover: image(card.querySelector('.xqbj-list-rows-image img, img')),
          mediaKind: 'article',
          ...(author ? { authors: [author] } : {}),
        });
      }
      if (!items.length && !doc.querySelector('.xqbj-list, .van-pagination')) {
        throw Park.error('PARSE', '加载失败');
      }
      return { items, page, hasNext: !!doc.querySelector('link[rel="next"], .van-pagination__item.next a, .van-pagination__item.next') };
    },

    async feed(key, { page = 1 } = {}) {
      page = pageValue(page);
      if (key !== 'latest') throw Park.error('CONFIG', '访问受限');
      const path = page === 1 ? '/' : '/page/' + page + '/';
      return this.cards(await this.document(path), page);
    },

    async search({ keyword, page = 1 } = {}) {
      page = pageValue(page);
      const value = String(keyword || '').trim();
      if (!value || value.length > 200) throw Park.error('CONFIG', '访问受限');
      const path = '/search_contents/' + encodeURIComponent(value) + '/'
        + (page === 1 ? '' : page + '/');
      return this.cards(await this.document(path), page);
    },

    articleBody(doc) {
      const root = doc.querySelector('.text.text-content');
      if (!root) throw Park.error('PARSE', '加载失败');
      const blocks = [], videos = new Map();
      let pending = '';
      const flush = () => {
        const value = pending.replace(/\s+/g, ' ').trim();
        if (value) blocks.push({ type: 'text', text: value });
        pending = '';
      };
      const walk = (node, inText = false) => {
        if (node.nodeType === 3) { if (inText) pending += node.textContent || ''; return; }
        if (node.nodeType !== 1) return;
        const tag = node.tagName.toUpperCase();
        if (/^(SCRIPT|STYLE|IFRAME|NAV|FORM|TEMPLATE|NOSCRIPT|SVG)$/.test(tag)) return;
        if (node.matches('.dplayer, [data-video_id][data-config], [data-video_id][config]')) {
          flush();
          const vid = node.getAttribute('data-video_id') || '';
          let data = null;
          try { data = JSON.parse(node.getAttribute('data-config') || node.getAttribute('config') || '{}'); } catch (_) {}
          const url = imageUrl(data?.video?.url);
          const pathname = url ? new URL(url).pathname : '';
          const format = /\.m3u8$/i.test(pathname) ? 'hls' : /\.mp4$/i.test(pathname) ? 'mp4' : '';
          const preview = imageUrl(data?.video?.pic || data?.video?.poster);
          // 同一帖子多个播放器共用 data-video_id，用序号区分
          const key = vid + '_' + videos.size;
          videos.set(key, { url, format, preview });
          blocks.push({ type: 'video', id: key, preview });
          return;
        }
        if (tag === 'IMG') {
          flush();
          const url = image(node);
          if (url) blocks.push({ type: 'image', url });
          return;
        }
        if (inText && tag === 'BR') { pending += ' '; return; }
        const paragraph = /^(P|BLOCKQUOTE|H[1-6]|LI|FIGCAPTION)$/.test(tag);
        if (paragraph) flush();
        for (const child of node.childNodes || []) walk(child, inText || paragraph);
        if (paragraph) flush();
      };
      for (const child of root.children || []) walk(child);
      flush();
      return { blocks, videos };
    },

    // 详情页原站「推荐」区块：.recommend-container .list，只有 4 条，
    // 卡片含封面、标题、日期、评论数，无时长、无付费标记。
    recommendItems(doc, selfId) {
      const items = [], seen = new Set([selfId]);
      for (const card of doc.querySelectorAll('.recommend-container .list')) {
        const link = card.querySelector('a[href*="/archives/"]');
        const id = itemId(link?.getAttribute('href'));
        const title = text(card.querySelector('h3'))
          || (card.querySelector('img')?.getAttribute('alt') || '').trim();
        if (!id || !title || seen.has(id)) continue;
        seen.add(id);
        const date = text(card.querySelector('.time'));
        items.push({
          id, title,
          cover: image(card.querySelector('.img img, img')),
          mediaKind: 'article',
          ...(/^\d{4}-\d{2}-\d{2}$/.test(date) ? { uploaded: date } : {}),
        });
      }
      return items;
    },

    async detail(value) {
      const id = idValue(value);
      const path = '/archives/' + id + '/';
      const doc = await this.document(path);
      const title = text(doc.querySelector('h1.novel-title, h1'));
      const { blocks } = this.articleBody(doc);
      if (!title || !blocks.length) throw Park.error('PARSE', '加载失败');
      const author = text(doc.querySelector('.blogger-name-text'));
      const dateText = text(doc.querySelector('.detail-info-desc .is-desktop'));
      const uploaded = /(\d{4}-\d{2}-\d{2})/.exec(dateText)?.[1] || '';
      const cover = blocks.find(b => b.type === 'image')?.url
        || blocks.find(b => b.type === 'video')?.preview || '';
      // 相关作品：同连载上下集优先，不足用原站推荐+首页最新补齐到 20 条。
      // 命中硬过滤词的帖子一律不进相关；当前帖子命中时不做连载搜索。
      const related = [], seen = new Set([id]);
      const push = item => {
        if (related.length >= 20 || seen.has(item.id) || blocked(item.title)) return;
        seen.add(item.id); related.push(item);
      };
      if (!blocked(title)) {
        const info = seriesOf(title);
        if (info && info.series.length >= 2 && !blocked(info.series)) {
          try {
            const path = '/search_contents/' + encodeURIComponent(info.series) + '/';
            const found = this.cards(await this.document(path), 1).items
              .filter(i => i.id !== id && !blocked(i.title)
                && squash(i.title).startsWith(squash(info.series)));
            found.sort((a, b) => {
              const ea = episodeOf(a.title, info.series);
              const eb = episodeOf(b.title, info.series);
              if (ea != null && eb != null) return ea - eb;
              if (ea != null) return -1;
              if (eb != null) return 1;
              return Number(b.id) - Number(a.id);
            });
            // 同系列至少 2 集才算连载，否则不占用相关位
            if (found.length >= 2) found.forEach(push);
          } catch (_) { /* 连载搜索失败走推荐补齐 */ }
        }
      }
      this.recommendItems(doc, id).forEach(push);
      if (related.length < 20) {
        try {
          for (const item of this.cards(await this.document('/'), 1).items) push(item);
        } catch (_) { /* 补齐失败保留已有相关 */ }
      }
      return {
        id, title, url: HOME + path, blocks, mediaKind: 'article',
        cover, uploaded, related,
        ...(author ? { authors: [author] } : {}),
      };
    },

    async videos(value, episodeId) {
      const id = idValue(value);
      const episode = String(episodeId || '');
      const doc = await this.document('/archives/' + id + '/');
      const { videos } = this.articleBody(doc);
      const video = videos.get(episode) || [...videos.values()].find(v => v.format);
      if (!video?.format || !video.url) throw Park.error('UNSUPPORTED', '该媒体暂不支持，请在原站打开');
      return [{
        quality: 0, label: '原画', url: video.url, format: video.format,
        preferred: true, headers: { Referer: HOME + '/archives/' + id + '/' },
      }];
    },
  });
})();
