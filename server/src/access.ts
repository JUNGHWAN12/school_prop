import { SlidingLimiter } from './limits';

/** 학교 공용 접속 키 확인. 키는 Cloudflare 시크릿(ACCESS_KEY)에만 두고, 없으면 열어 두지 않고 차단한다. */
export type AccessResult = 'ok' | 'denied' | 'blocked' | 'not_configured';

// 키를 바꾼 날 이전 키가 저장된 교직원들이 같은 학교 IP로 접속해도 학교 전체가 막히지 않을 만큼 여유를 둔다
const MAX_FAILURES = 30;
const WINDOW_MS = 5 * 60_000;

/** 해시한 뒤 끝까지 비교해, 응답 시간으로 키의 길이나 앞부분을 추측할 수 없게 한다 */
async function sameKey(a: string, b: string): Promise<boolean> {
  const digest = async (s: string) => new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)));
  const [x, y] = await Promise.all([digest(a), digest(b)]);
  return x.reduce((diff, v, i) => diff | (v ^ y[i]), 0) === 0;
}

/** 헤더에는 한글을 넣을 수 없어 웹이 URL 인코딩해 보낸다 */
function decodeKey(header: string | undefined): string {
  try {
    return decodeURIComponent(header ?? '').trim();
  } catch {
    return '';
  }
}

export class AccessGuard {
  // 틀린 시도만 센다(인스턴스 메모리 기준). 학교는 한 IP를 같이 쓰므로 맞는 키는 횟수에 넣지 않는다.
  private failures = new SlidingLimiter(MAX_FAILURES, WINDOW_MS);

  async check(accessKey: string | undefined, header: string | undefined, ip: string): Promise<AccessResult> {
    const expected = accessKey?.trim();
    if (!expected) return 'not_configured';
    if (this.failures.isFull(ip)) return 'blocked';
    if (await sameKey(decodeKey(header), expected)) return 'ok';
    this.failures.allow(ip);
    return 'denied';
  }
}
