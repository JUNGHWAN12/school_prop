/** 공용 접속 키를 이 브라우저에 기억한다. 저장소를 쓸 수 없으면(시크릿 모드 등) 새로고침 때 다시 입력한다. */
const KEY = 'edu-approval-access-key';

export function loadAccessKey(): string {
  try { return localStorage.getItem(KEY) ?? ''; } catch { return ''; }
}
export function saveAccessKey(key: string) {
  try { localStorage.setItem(KEY, key); } catch { /* 저장 실패는 무시 */ }
}
export function clearAccessKey() {
  try { localStorage.removeItem(KEY); } catch { /* 저장소 사용 불가 */ }
}
