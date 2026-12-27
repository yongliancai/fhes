// 登入證明（ADR-031）：nonce ＝ verifier 的雜湊。
// nonce 交給 Google，學生系統也會看到；verifier 只交給老師端主機。
// 學生系統就算被攻破，也不能把老師的 Google 憑證拿去登入老師端主機。
const b64url = (bytes) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
export const createLoginProof = async (webCrypto = globalThis.crypto) => {
    const verifier = b64url(webCrypto.getRandomValues(new Uint8Array(32)));
    const digest = await webCrypto.subtle.digest('SHA-256', new TextEncoder().encode(`fhes-teacher-store|${verifier}`));
    return { verifier, nonce: b64url(new Uint8Array(digest)) };
};
