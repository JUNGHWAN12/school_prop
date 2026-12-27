import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from './app';
import type { Env } from './env';

const ORIGIN = 'https://junghwan12.github.io';
const env: Env = { ACCESS_KEY: 'school-key-2026', UPSTAGE_API_KEY: 'u', FALLBACK_PROVIDER: 'none', ALLOWED_ORIGIN: ORIGIN, TURNSTILE_SECRET_KEY: 's', RATE_LIMIT_PER_MIN: '1000' };
type App = ReturnType<typeof createApp>;

const headers = (key?: string, ip = '1.1.1.1') => ({ origin: ORIGIN, 'cf-connecting-ip': ip, 'x-turnstile-token': 't', ...(key === undefined ? {} : { 'x-access-key': encodeURIComponent(key) }) });
const access = (app: App, key?: string, ip?: string) => app.request('/api/access', { method: 'POST', headers: headers(key, ip) });
const extract = (app: App, key?: string, ip?: string) => {
  const fd = new FormData();
  fd.append('file', new File(['x'], 'q.pdf', { type: 'application/pdf' }));
  return app.request('/api/extract', { method: 'POST', body: fd, headers: headers(key, ip) });
};

let calls: string[];
beforeEach(() => {
  calls = [];
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    calls.push(url);
    if (url.includes('turnstile')) return Response.json({ success: true });
    if (url.includes('document-digitization')) return Response.json({ content: { text: '책 1 10,000 10,000' } });
    return Response.json({ choices: [{ message: { content: JSON.stringify({ vat_mode: 'included', items: [{ item_name: '책', quantity: 1, unit_price: 10000 }] }) } }] });
  }));
});
afterEach(() => vi.unstubAllGlobals());

describe('공용 접속 키', () => {
  it('맞는 키는 통과, 없거나 틀린 키는 401', async () => {
    const app = createApp(() => env);
    expect((await access(app, 'school-key-2026')).status).toBe(200);
    for (const k of [undefined, '', 'wrong', 'school-key-202', 'school-key-20266']) {
      const r = await access(app, k);
      expect(r.status).toBe(401);
      expect(await r.json()).toMatchObject({ error: 'ACCESS_DENIED' });
    }
  });

  it('분석 API도 매번 키를 확인하고, 틀리면 외부 호출이 전혀 없음', async () => {
    const app = createApp(() => env);
    expect((await extract(app)).status).toBe(401);
    expect((await extract(app, 'wrong')).status).toBe(401);
    expect(calls).toEqual([]);
    expect((await extract(app, 'school-key-2026')).status).toBe(200);
  });

  it('틀린 요청은 일일 상한을 소모하지 않음', async () => {
    const app = createApp(() => ({ ...env, DAILY_CALL_LIMIT: '1' }));
    for (let i = 0; i < 3; i++) await extract(app, 'wrong');
    expect((await extract(app, 'school-key-2026')).status).toBe(200);
  });

  it('서버에 키가 없으면(공백 포함) 열어 두지 않고 503', async () => {
    for (const ACCESS_KEY of [undefined, '', '  ']) {
      const app = createApp(() => ({ ...env, ACCESS_KEY }));
      expect((await access(app, '')).status).toBe(503);
      const r = await extract(app, 'anything');
      expect(r.status).toBe(503);
      expect(await r.json()).toMatchObject({ error: 'ACCESS_NOT_CONFIGURED' });
    }
    expect(calls).toEqual([]);
  });

  it('한글 키와 앞뒤 공백·줄바꿈 처리', async () => {
    const app = createApp(() => ({ ...env, ACCESS_KEY: '우리학교 행정실!\n' }));
    expect((await access(app, ' 우리학교 행정실! ')).status).toBe(200);
  });

  it('깨진 인코딩은 오류 없이 401', async () => {
    const r = await createApp(() => env).request('/api/access', { method: 'POST', headers: { origin: ORIGIN, 'x-access-key': '%E0%A4%A' } });
    expect(r.status).toBe(401);
  });

  it('30회 틀리면 그 IP만 차단(두 API 공통), 맞는 키 사용은 횟수에 넣지 않음', async () => {
    const app = createApp(() => env);
    for (let i = 0; i < 40; i++) expect((await access(app, 'school-key-2026')).status).toBe(200);
    for (let i = 0; i < 15; i++) expect((await access(app, 'wrong')).status).toBe(401);
    for (let i = 0; i < 15; i++) expect((await extract(app, 'wrong')).status).toBe(401);
    const r = await access(app, 'school-key-2026');
    expect(r.status).toBe(429);
    expect(await r.json()).toMatchObject({ error: 'ACCESS_BLOCKED' });
    expect((await extract(app, 'school-key-2026')).status).toBe(429);
    expect((await access(app, 'school-key-2026', '2.2.2.2')).status).toBe(200);
  });

  it('5분이 지나면 차단 해제', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      const app = createApp(() => env);
      for (let i = 0; i < 30; i++) await access(app, 'wrong');
      expect((await access(app, 'school-key-2026')).status).toBe(429);
      vi.setSystemTime(Date.now() + 5 * 60_000 + 1);
      expect((await access(app, 'school-key-2026')).status).toBe(200);
    } finally {
      vi.useRealTimers();
    }
  });

  it('다른 사이트에서는 키 확인도 불가, CORS 허용 헤더에 X-Access-Key 포함', async () => {
    const app = createApp(() => env);
    expect((await app.request('/api/access', { method: 'POST', headers: { origin: 'https://evil.example', 'x-access-key': 'school-key-2026' } })).status).toBe(403);
    const p = await app.request('/api/access', { method: 'OPTIONS', headers: { origin: ORIGIN, 'access-control-request-method': 'POST' } });
    expect(p.headers.get('access-control-allow-headers')).toContain('X-Access-Key');
  });
});
