import { useState } from 'react';
import { KeyRound } from 'lucide-react';
import { ApiError } from '../lib/api';
import { useStore } from '../store/useStore';

/** 접속 키 입력 화면. 실제 차단은 서버가 하며(분석 요청마다 재확인), 이 화면은 입력을 돕는 역할이다. */
export function AccessGate() {
  const enter = useStore((s) => s.enter);
  const notice = useStore((s) => s.accessNotice);
  const [key, setKey] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      await enter(key);
    } catch (x) {
      setError(x instanceof ApiError ? x.message : '서버에 연결하지 못했습니다. 잠시 후 다시 시도해 주세요.');
      setBusy(false);
    }
  };

  return (
    <div className="grid min-h-screen place-items-center bg-slate-50 p-4 text-slate-900">
      <form onSubmit={submit} className="w-full max-w-sm space-y-4 rounded-xl bg-white p-6 shadow">
        <h1 className="flex items-center gap-2 text-lg font-semibold"><KeyRound size={20} /> Edu-Approval</h1>
        {notice && <p className="rounded bg-amber-50 p-2 text-sm text-amber-900">{notice}</p>}
        <label className="block text-sm text-slate-600">
          학교에서 안내받은 접속 키를 입력하세요.
          <input
            // 사이트는 키를 저장하지 않지만, 원하는 사람은 브라우저의 비밀번호 저장 기능을 쓸 수 있다
            type="password"
            autoFocus
            autoComplete="current-password"
            value={key}
            onChange={(e) => setKey(e.target.value)}
            className="mt-2 w-full rounded border border-slate-300 px-3 py-2 text-base text-slate-900"
          />
        </label>
        {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
        <button disabled={busy || !key.trim()} className="w-full rounded bg-blue-600 py-2 text-white disabled:opacity-50">
          {busy ? '확인 중…' : '들어가기'}
        </button>
        <p className="text-xs text-slate-500">사이트를 새로 열 때마다 키를 다시 확인합니다. 공용 PC에서는 브라우저의 비밀번호 저장을 사용하지 마세요.</p>
      </form>
    </div>
  );
}
