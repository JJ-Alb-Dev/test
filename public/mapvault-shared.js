(function (global) {
  function escapeHtml(s) {
    if (s == null || s === '') return '';
    return String(s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function toEmbed(url, opts) {
    const strict = opts && opts.strict;
    if (!url || typeof url !== 'string') return strict ? '' : '';
    url = url.trim();
    if (!url) return strict ? '' : '';
    if (url.includes('/maps/embed')) return url;
    const pb = url.match(/pb=([^&]+)/);
    if (pb) return `https://www.google.com/maps/embed?pb=${pb[1]}`;
    if (url.includes('google.com/maps') || url.includes('maps.app.goo.gl') || url.includes('goo.gl/maps'))
      return `https://maps.google.com/maps?output=embed&q=${encodeURIComponent(url)}&z=14`;
    return strict ? '' : url;
  }

  global.MapVault = { escapeHtml, toEmbed };
})(typeof window !== 'undefined' ? window : globalThis);
