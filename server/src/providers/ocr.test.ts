import { afterEach, describe, expect, it, vi } from 'vitest';
import { finalizeExtraction } from '../extraction';
import { maskPersonalInfo } from '../masking/mask';
import { isReadable, upstageOcr } from './upstage';

const env = { UPSTAGE_API_KEY: 'u' };
const pdf = new File(['x'], 'q.pdf', { type: 'application/pdf' });
const GOOD = '<table><tr><td>품명</td><td>수량</td><td>단가</td><td>금액</td></tr><tr><td>소논문 표지 인디고컬러</td><td>5</td><td>20,000</td><td>100,000</td></tr></table>';
/** 한글(HWP) 문서를 macOS에서 PDF로 저장했을 때처럼 글자 정보가 사용자 정의 영역 문자로 깨진 텍스트 */
const BROKEN = `<p>${'\u{F0832}'.repeat(13)}</p><p>\u{F0099}</p>`;

const mock = (reply: (ocr: string) => Response) => {
  const modes: string[] = [];
  vi.stubGlobal('fetch', vi.fn(async (_u: string, init?: RequestInit) => {
    const mode = String((init?.body as FormData).get('ocr'));
    modes.push(mode);
    return reply(mode);
  }));
  return modes;
};
const text = (t: string) => Response.json({ content: { html: t } });
afterEach(() => vi.unstubAllGlobals());

describe('글자 정보가 깨진 PDF', () => {
  it('읽을 수 있는 텍스트인지 판별', () => {
    expect(isReadable(GOOD)).toBe(true);
    expect(isReadable(BROKEN)).toBe(false);
    expect(isReadable('')).toBe(false);
    expect(isReadable('<table class="견적서 품명 수량 단가 금액 1234"></table>')).toBe(false); // 태그 속 글자는 제외
    expect(isReadable(GOOD + '\u{F0832}'.repeat(40))).toBe(false); // 일부만 정상
    expect(isReadable(GOOD + '\uF0A7')).toBe(true); // 한글 문서의 글머리 기호 정도는 정상
  });
  it('정상 PDF는 한 번만 호출(auto)', async () => {
    const modes = mock(() => text(GOOD));
    expect(await upstageOcr(env, pdf)).toBe(GOOD);
    expect(modes).toEqual(['auto']);
  });
  it('깨졌으면 이미지로 바꿔 다시 읽음(force)', async () => {
    const modes = mock((m) => text(m === 'force' ? GOOD : BROKEN));
    expect(await upstageOcr(env, pdf)).toBe(GOOD);
    expect(modes).toEqual(['auto', 'force']);
  });
  it('스캔 PDF처럼 텍스트가 비어 있어도 다시 읽음', async () => {
    const modes = mock((m) => text(m === 'force' ? GOOD : ''));
    expect(await upstageOcr(env, pdf)).toBe(GOOD);
    expect(modes).toEqual(['auto', 'force']);
  });
  it('이미지는 이미 OCR된 결과라 다시 읽지 않음', async () => {
    const modes = mock(() => text('흐린 사진'));
    await upstageOcr(env, new File(['x'], 'q.png', { type: 'image/png' }));
    expect(modes).toEqual(['auto']);
  });
  it('다시 읽어도 비어 있으면 실패, 인증 오류는 재시도하지 않음', async () => {
    mock(() => text(''));
    await expect(upstageOcr(env, pdf)).rejects.toThrow('추출하지 못했습니다');
    const modes = mock(() => new Response('bad key', { status: 401 }));
    await expect(upstageOcr(env, pdf)).rejects.toThrow('401');
    expect(modes).toEqual(['auto']);
  });
});

describe('인쇄물 제작 견적서(설명 행에 수량·금액 없음)', () => {
  const ocr = `<table><tr><td>상호(법인명)</td><td>가상디자인</td><td>성명</td><td>홍 길 동 (인)</td></tr><tr><td>사업장 주소</td><td>가상시 예시로13길 3 / 2층</td></tr><tr><td>전 화 번 호</td><td>010-1234-5678</td></tr></table>
<p>견적금액 : 일금일십만원정(₩100,000)</p>
<table><tr><td>표지 210g 인디고컬러</td><td>210×297</td><td>5</td><td>부</td><td>20,000</td><td>100,000</td></tr><tr><td>내지 100g</td></tr><tr><td colspan="5">합 계 금 액</td><td>100,000</td><td>부가세포함</td></tr></table>
<p>계좌번호 : 농협 312-0000-1111-22 예금주 : 홍길동(가상디자인)</p>`;
  const { text: masked } = maskPersonalInfo(ocr);
  it('대표자·예금주 이름, 주소, 전화, 계좌를 가림', () => {
    for (const s of ['홍 길 동', '홍길동', '예시로13길', '1234', '0000']) expect(masked).not.toContain(s);
    expect(masked).toContain('가상디자인');
  });
  it('합계 100,000원과 일치', () => {
    const n = finalizeExtraction({ vat_mode: 'unknown', items: [{ item_name: '표지 210g 인디고컬러', spec: '210×297', unit: '부', quantity: 5, unit_price: 20000, line_amount: 100000 }] }, masked);
    expect(n).toMatchObject({ statedTotal: 100000, vatMode: 'included', warnings: [] });
  });
});
