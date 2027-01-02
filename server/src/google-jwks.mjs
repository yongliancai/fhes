// Google 公開金鑰（學生端與老師端兩個程式共用；不含任何略過驗證的開關）
export const GOOGLE_JWKS_URL = 'https://www.googleapis.com/oauth2/v3/certs';

/** Google JWKS 快取：依 Cache-Control max-age；找不到 kid 時強制重抓（至少間隔 60 秒） */
export const googleJwks = (fetchFn = fetch) => {
    let cache = null; let until = 0; let lastForced = 0;
    return async (force = false) => {
        const t = Date.now();
        if (cache && !force && t < until) return cache;
        if (cache && force && t - lastForced < 60_000) return cache;
        if (force) lastForced = t;
        const r = await fetchFn(GOOGLE_JWKS_URL);
        if (!r.ok) throw new Error('無法取得 Google 公開金鑰');
        cache = await r.json();
        const m = /max-age=(\d+)/.exec(r.headers.get('cache-control') || '');
        until = t + Math.min(Number(m?.[1] || 3600), 86400) * 1000;
        return cache;
    };
};
