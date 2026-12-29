/* 91porny HentaiPark 第三方站点插件（最小可用版）
 * 站点结构实测（2026-12-29）：列表 /video/category/<分类>[/<页>]，
 * 卡片 .colVideoList，详情 /video/view/<20位十六进制id>，
 * 详情页 video#video-play 的 data-src 为 HLS 地址、data-poster 为封面，
 * 搜索 /search?keywords=<关键词>。
 */
(function () {
  'use strict';
  const HOME = 'https://91porny.com';
  const text = node => Park.html.text(node);
  const FEEDS = {
    top: '/video/category/top-list',
    latest: '/video/category/latest',
    hot: '/video/category/hot-list',
  };

  function pageValue(value) {
    const page = Number(value ?? 1);
    if (!Number.isSafeInteger(page) || page < 1 || page > 100000) throw Park.error('CONFIG', '访问受限');
    return page;
  }
  function idValue(value) {
    const id = String(value || '');
    if (!/^[0-9a-f]{20}$/.test(id)) throw Park.error('NOT_FOUND', '内容不存在');
    return id;
  }
  function absUrl(value) {
    try {
      if (!value) return '';
      const url = new URL(String(value).trim(), HOME);
      if (url.protocol !== 'https:' && url.protocol !== 'http:') return '';
      url.protocol = 'https:';
      return Park.url.parse(url.href, HOME, [url.hostname])?.href || '';
    } catch (_) { return ''; }
  }
  function itemId(href) {
    try {
      const url = new URL(href, HOME);
      if (url.hostname !== '91porny.com' && url.hostname !== 'www.91porny.com') return '';
      return /^\/video\/view\/([0-9a-f]{20})\/?$/.exec(url.pathname)?.[1] || '';
    } catch (_) { return ''; }
  }

  Park.register({
    key: 'porny91',
    name: '91porny',
    version: '0.1.4',
    minAppVersion: '0.13.6',
    type: 'video',
    category: 'adult',
    color: '#D81B60',
    language: 'zh',
    description: '91porny 视频，支持热门、最新、搜索与播放',
    homepage: HOME,
    domains: ['91porny.com'],
    network: { mode: 'native', vpnHint: true },
    imageHeaders: { Referer: HOME + '/' },
    media: { mode: 'native', scope: 'session', origin: HOME },
    linkPatterns: ['(?:www\\.)?91porny\\.com/video/view/([0-9a-f]{20})(?:/|$|[?#])'],
    idPattern: '^([0-9a-f]{20})$',
    defaultFeed: 'top',
    feeds: [
      { key: 'top', label: '本月最热' },
      { key: 'latest', label: '最新' },
      { key: 'hot', label: '热门' },
    ],
    searchHint: '搜索视频',

    async document(path) {
      const url = new URL(path, HOME).href;
      const res = await this.http.get(url, { timeout: 20000 });
      this.http.ensureOk(res);
      return Park.html.parse(res.body);
    },

    cards(doc) {
      const items = [], seen = new Set();
      for (const card of doc.querySelectorAll('.colVideoList')) {
        const link = card.querySelector('a.title[href*="/video/view/"], a[href*="/video/view/"]');
        const id = itemId(link?.getAttribute('href'));
        const title = text(card.querySelector('a.title')) || (link?.getAttribute('title') || '').trim();
        if (!id || !title || seen.has(id)) continue;
        seen.add(id);
        const author = text(card.querySelector('a[href^="/author/"]'));
        // 列表页封面是 img.img 的 src；详情页相关作品没有 img，
        // 封面在 div.img 的 style background-image 里（2026-12-29 实测）。
        let cover = card.querySelector('img.img, img')?.getAttribute('src') || '';
        if (!cover) {
          const style = card.querySelector('div.img[style]')?.getAttribute('style') || '';
          cover = /background-image:\s*url\(['"]?([^'")]+)['"]?\)/.exec(style)?.[1] || '';
        }
        // 时长在卡片角标 small.layer，格式 HH:MM:SS（列表/搜索/相关
        // 作品卡片实测均有）；去掉 00 小时头显示为 MM:SS，超 1 小时
        // 保留 H:MM:SS。取不到就留空，不估算。
        const rawDuration = text(card.querySelector('small.layer')).trim();
        const duration = /^00:(\d{2}:\d{2})$/.exec(rawDuration)?.[1]
          || (/^\d{1,2}:\d{2}:\d{2}$/.test(rawDuration) ? rawDuration : '');
        items.push({
          id, title,
          cover: absUrl(cover),
          coverAspect: 16 / 9,
          ...(duration ? { duration } : {}),
          ...(author ? { authors: [author] } : {}),
        });
      }
      return items;
    },

    list(doc, page) {
      const items = this.cards(doc);
      if (!items.length && !doc.querySelector('.pagination')) {
        throw Park.error('PARSE', '加载失败');
      }
      const next = [...doc.querySelectorAll('.pagination a.page-link[href]')]
        .some(a => {
          const href = a.getAttribute('href') || '';
          return href.endsWith('/' + (page + 1)) || href.includes('page=' + (page + 1));
        });
      return { items, page, hasNext: next };
    },

    async feed(key, { page = 1 } = {}) {
      page = pageValue(page);
      const base = FEEDS[key];
      if (!base) throw Park.error('CONFIG', '访问受限');
      const path = page === 1 ? base : base + '/' + page;
      return this.list(await this.document(path), page);
    },

    async search({ keyword, page = 1 } = {}) {
      page = pageValue(page);
      const value = String(keyword || '').trim();
      if (!value || value.length > 200) throw Park.error('CONFIG', '访问受限');
      const path = '/search?keywords=' + encodeURIComponent(value)
        + (page === 1 ? '' : '&page=' + page);
      return this.list(await this.document(path), page);
    },

    async detail(value) {
      const id = idValue(value);
      const path = '/video/view/' + id;
      const doc = await this.document(path);
      const meta = key => doc.querySelector('meta[property="og:' + key + '"]')?.getAttribute('content')?.trim();
      const title = text(doc.querySelector('h4.container-title')) || meta('title') || '';
      const player = doc.querySelector('video#video-play, video[data-src]');
      const cover = absUrl(player?.getAttribute('data-poster') || meta('image'));
      if (!title) throw Park.error('PARSE', '加载失败');
      const author = text(doc.querySelector('.videoInfos a[href^="/author/"], a[href^="/author/"]'));
      // 原站「相关作品」推的全是刚上传未转码的视频（2026-12-29 实测
      // 8/8 为转码占位流），点进去全是转码提示；改用本月最热列表，
      // 那些已转码可播。拉不到就给空列表，不回退到占位推荐。
      let related = [];
      try {
        related = this.cards(await this.document(FEEDS.top)).filter(i => i.id !== id);
      } catch (_) { related = []; }
      return {
        id, title, url: HOME + path, cover, coverAspect: 16 / 9,
        ...(author ? { authors: [author] } : {}),
        tags: [],
        chapters: [{ id: '_', title: '正片' }],
        related,
      };
    },

    async videos(value) {
      const id = idValue(value);
      const path = '/video/view/' + id;
      const doc = await this.document(path);
      const player = doc.querySelector('video#video-play, video[data-src]');
      const url = absUrl(player?.getAttribute('data-src') || player?.getAttribute('src'));
      const pathname = url ? new URL(url).pathname : '';
      const format = /\.m3u8$/i.test(pathname) ? 'hls' : /\.mp4$/i.test(pathname) ? 'mp4' : '';
      if (!format || !url) throw Park.error('UNSUPPORTED', '该媒体暂不支持，请在原站打开');
      // 新视频转码未完成时源站给的是占位流：m3u8 只有 1 个 6 秒分片，
      // 分片地址带 __vnotice=1002（2026-12-29 实测，最新列表普遍如此，
      // 本月最热为正常多分片）。能探到就给中文提示；探不到（跨域被
      // 框架拦截等）不拦播放，照常返回地址。
      if (format === 'hls') {
        try {
          const probe = await this.http.get(url, {
            timeout: 10000, headers: { Referer: HOME + path },
          });
          if (probe?.ok && typeof probe.body === 'string'
            && probe.body.includes('__vnotice')) {
            throw Park.error('UNSUPPORTED', '视频还在转码入库，过几天再来，先看本月最热里的');
          }
        } catch (e) {
          if (e && (e.code === 'UNSUPPORTED' || e.code === 'CANCELLED')) throw e;
        }
      }
      return [{
        quality: 0, label: '原画', url, format,
        preferred: true, headers: { Referer: HOME + path },
      }];
    },
  });
})();
