import type { Env } from '../env';
import { providerTimeoutMs } from '../env';
import { EXTRACTION_SCHEMA, assertRaw, buildSystemPrompt, parseJsonLoose, type RawExtraction, type VatChoice } from '../extraction';

/**
 * 엔드포인트·모델명은 Upstage 공식 문서 기준 기본값이며 환경변수로 교체 가능하다.
 * (Document Parse: POST {base}/document-digitization, Solar: OpenAI 호환 {base}/chat/completions)
 */
const base = (env: Env) => env.UPSTAGE_BASE_URL ?? 'https://api.upstage.ai/v1';

export class ProviderError extends Error {
  constructor(message: string, readonly status?: number, readonly retryable = true) {
    super(message);
  }
}

const classify = (status: number) => status === 429 || status >= 500;

/** 업스트림 오류 응답의 앞부분만 진단용으로 덧붙인다(견적서 내용은 포함되지 않음). */
export async function failure(res: Response, label: string): Promise<ProviderError> {
  const body = (await res.text().catch(() => '')).replace(/\s+/g, ' ').slice(0, 200);
  return new ProviderError(`${label}(${res.status})${body ? `: ${body}` : ''}`, res.status, classify(res.status));
}

/**
 * 사람이 읽을 수 있는 견적서 텍스트인지. 일부 PDF(예: 한글 문서를 macOS에서 저장)는 화면에는 정상으로 보여도
 * 내부 글자 정보가 사용자 정의 영역 문자로 깨져 있다.
 */
export function isReadable(content: string): boolean {
  const text = content.replace(/<[^>]*>/g, ' ');
  const count = (re: RegExp) => (text.match(re) ?? []).length;
  const hangul = count(/[가-힣]/g);
  return hangul >= 10 && count(/\d/g) >= 3 && count(/[\p{Co}\uFFFD]/gu) <= hangul * 0.2;
}

/**
 * 1단계: 견적서 파일 → 텍스트(OCR/문서 파싱).
 * PDF는 먼저 내부 글자 정보를 읽고(auto, 숫자가 정확함), 비었거나 깨졌으면 이미지로 바꿔 다시 읽는다(force).
 */
export async function upstageOcr(env: Env, file: File): Promise<string> {
  let text = await parseDocument(env, file, 'auto');
  if (file.type === 'application/pdf' && !isReadable(text)) {
    console.log(JSON.stringify({ evt: 'ocr_retry', reason: text.trim() ? 'unreadable_text' : 'no_text' }));
    text = await parseDocument(env, file, 'force');
  }
  if (!text.trim()) throw new ProviderError('문서에서 텍스트를 추출하지 못했습니다', 422, false);
  return text;
}

async function parseDocument(env: Env, file: File, ocr: 'auto' | 'force'): Promise<string> {
  if (!env.UPSTAGE_API_KEY) throw new ProviderError('UPSTAGE_API_KEY 미설정', 500, false);
  const form = new FormData();
  form.append('document', file);
  form.append('model', env.UPSTAGE_PARSE_MODEL ?? 'document-parse');
  form.append('ocr', ocr);
  const res = await fetch(`${base(env)}/document-digitization`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${env.UPSTAGE_API_KEY}` },
    body: form,
    signal: AbortSignal.timeout(providerTimeoutMs(env)),
  });
  if (!res.ok) throw await failure(res, 'Upstage 문서 파싱 실패');
  const j = (await res.json()) as {
    content?: { markdown?: string; text?: string; html?: string };
    text?: string;
    pages?: { text?: string }[];
  };
  return (
    j.content?.markdown || j.content?.text || j.content?.html || j.text || j.pages?.map((p) => p.text ?? '').join('\n') || ''
  );
}

/** 2단계: 마스킹된 텍스트 → 구조화 JSON (Solar) */
export async function solarExtract(env: Env, maskedText: string, vat: VatChoice = 'auto'): Promise<RawExtraction> {
  if (!env.UPSTAGE_API_KEY) throw new ProviderError('UPSTAGE_API_KEY 미설정', 500, false);
  const res = await fetch(`${base(env)}/chat/completions`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${env.UPSTAGE_API_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: env.UPSTAGE_SOLAR_MODEL ?? 'solar-pro2',
      temperature: 0,
      messages: [
        { role: 'system', content: buildSystemPrompt(vat) },
        { role: 'user', content: maskedText },
      ],
      response_format: { type: 'json_schema', json_schema: { name: 'quote', schema: EXTRACTION_SCHEMA, strict: false } },
    }),
    signal: AbortSignal.timeout(providerTimeoutMs(env)),
  });
  if (!res.ok) throw await failure(res, 'Solar 호출 실패');
  const j = (await res.json()) as { choices?: { message?: { content?: string } }[] };
  const content = j.choices?.[0]?.message?.content;
  if (!content) throw new ProviderError('Solar 응답이 비어 있습니다');
  return assertRaw(parseJsonLoose(content));
}
