import { create } from 'zustand';
import { clearAccessKey, loadAccessKey, saveAccessKey } from '../lib/accessKey';
import { ApiError, checkAccess, extract } from '../lib/api';
import { defaultParams, type TemplateParams } from '../lib/templates';
import { loadVatChoice, saveVatChoice, type VatChoice, type VatSource } from '../lib/vat';
import type { Item, TemplateType } from '../types';

let seq = 0;
export const newItem = (p: Partial<Item> = {}): Item => ({ id: `i${++seq}`, itemName: '', spec: '', unit: '개', quantity: 1, unitPrice: 0, ...p });

interface State {
  /** 공용 접속 키. 비어 있으면 키 입력 화면을 보여준다 */
  accessKey: string;
  accessNotice: string | null;
  enter(key: string): Promise<void>;
  file: File | null;
  previewUrl: string | null;
  status: 'idle' | 'loading' | 'done' | 'error';
  error: string | null;
  errorDetail: string | null;
  warnings: string[];
  meta: { provider?: string; fallbackUsed?: boolean; vendorName?: string; statedTotal?: number; vatMode?: string; vatSource?: VatSource } | null;
  items: Item[];
  template: TemplateType;
  params: TemplateParams;
  bodyOverride: string | null;

  vatChoice: VatChoice;
  setVatChoice(v: VatChoice): void;
  analyze(file: File): Promise<void>;
  setTemplate(t: TemplateType): void;
  setParams(p: Partial<TemplateParams>): void;
  setBody(text: string | null): void;
  updateItem(id: string, patch: Partial<Item>): void;
  addItem(): void;
  removeItem(id: string): void;
}

export const useStore = create<State>((set, get) => ({
  accessKey: loadAccessKey(),
  accessNotice: null,
  async enter(input) {
    const accessKey = input.trim();
    await checkAccess(accessKey);
    saveAccessKey(accessKey);
    set({ accessKey, accessNotice: null, error: null, errorDetail: null });
  },
  file: null,
  previewUrl: null,
  status: 'idle',
  error: null,
  errorDetail: null,
  warnings: [],
  meta: null,
  items: [newItem()],
  template: 'TEMPLATE_PURCHASE',
  params: defaultParams(),
  bodyOverride: null,
  vatChoice: loadVatChoice(),

  setVatChoice(vatChoice) {
    saveVatChoice(vatChoice);
    set({ vatChoice });
  },
  async analyze(file) {
    const prev = get().previewUrl;
    if (prev) URL.revokeObjectURL(prev);
    set({ file, previewUrl: URL.createObjectURL(file), status: 'loading', error: null, errorDetail: null, warnings: [], meta: null });
    try {
      const r = await extract(file, get().accessKey, get().vatChoice);
      set({
        status: 'done',
        items: r.items.length ? r.items.map((i) => newItem(i)) : [newItem()],
        template: r.suggestedTemplate,
        bodyOverride: null,
        warnings: r.warnings ?? [],
        meta: { provider: r.provider, fallbackUsed: r.fallbackUsed, vendorName: r.vendorName, statedTotal: r.statedTotal, vatMode: r.vatMode, vatSource: r.vatSource },
      });
    } catch (e) {
      // 키가 바뀐 경우: 키 입력 화면으로 돌아간다(작업 중이던 품목·품의문은 유지)
      if (e instanceof ApiError && e.code === 'ACCESS_DENIED') {
        clearAccessKey();
        set({ accessKey: '', accessNotice: '접속 키가 변경되었습니다. 새 키를 입력하면 작업 중이던 내용으로 돌아갑니다.', status: 'idle' });
        return;
      }
      set({ status: 'error', error: e instanceof Error ? e.message : '알 수 없는 오류', errorDetail: e instanceof ApiError ? e.detail || null : null });
    }
  },
  setTemplate: (template) => set({ template, bodyOverride: null }),
  setParams: (p) => set((s) => ({ params: { ...s.params, ...p }, bodyOverride: null })),
  setBody: (bodyOverride) => set({ bodyOverride }),
  updateItem: (id, patch) => set((s) => ({ items: s.items.map((i) => (i.id === id ? { ...i, ...patch } : i)), bodyOverride: null })),
  addItem: () => set((s) => ({ items: [...s.items, newItem()] })),
  removeItem: (id) => set((s) => ({ items: s.items.filter((i) => i.id !== id), bodyOverride: null })),
}));
