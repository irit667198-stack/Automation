import React, { useEffect, useRef, useState } from 'react';
import { Loader2, Package, Plus, Search, Trash2 } from 'lucide-react';
import { toPersianDigits } from '../shared/workflow';
import type { SepidarAmountUnit, SepidarOrderLineItem } from '../shared/sepidar';
import { apiRequest } from '../utils/api';

export interface SepidarCustomerOption {
  id: number;
  code: string;
  title: string;
  mobile: string;
  phoneNumber: string;
}

export interface SepidarItemOption {
  id: number;
  code: string;
  title: string;
  price: number | null;
  priceToman: number | null;
  totalInventory: number;
}

interface SepidarCustomerInputProps {
  id: string;
  token: string;
  sepidarAvailable: boolean;
  value: string;
  onChange: (value: string) => void;
  onSelectCustomer: (customer: SepidarCustomerOption) => void;
}

export const SepidarCustomerInput: React.FC<SepidarCustomerInputProps> = ({
  id,
  token,
  sepidarAvailable,
  value,
  onChange,
  onSelectCustomer,
}) => {
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [options, setOptions] = useState<SepidarCustomerOption[]>([]);
  const [errorText, setErrorText] = useState('');
  const wrapperRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    function handleOutside(e: MouseEvent) {
      if (wrapperRef.current && !wrapperRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    }
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, []);

  useEffect(() => {
    if (!sepidarAvailable || !open) return;
    let cancelled = false;
    const timer = window.setTimeout(async () => {
      setLoading(true);
      setErrorText('');
      try {
        const q = encodeURIComponent(value.trim());
        const res = await apiRequest<{ customers: SepidarCustomerOption[]; available: boolean }>(
          `/api/sepidar/lookup/customers?q=${q}`,
          { token },
        );
        if (!cancelled) setOptions(res.customers || []);
      } catch (err) {
        if (!cancelled) {
          setOptions([]);
          setErrorText((err as Error).message);
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }, 250);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [sepidarAvailable, open, value, token]);

  return (
    <div ref={wrapperRef} className="relative">
      <label htmlFor={id} className="flex items-center justify-between text-xs font-medium text-slate-700 mb-1">
        <span>نام مشتری / شرکت</span>
        {sepidarAvailable && (
          <span className="text-[11px] text-emerald-700 font-normal">جستجوی زنده از سپیدار</span>
        )}
      </label>
      <div className="relative">
        <input
          id={id}
          type="text"
          required
          autoComplete="off"
          value={value}
          onFocus={() => sepidarAvailable && setOpen(true)}
          onKeyDown={(e) => {
            if (e.key === 'Escape') setOpen(false);
          }}
          onChange={(e) => {
            onChange(e.target.value);
            if (sepidarAvailable) setOpen(true);
          }}
          placeholder={sepidarAvailable ? 'نام یا کد مشتری را برای جستجو در سپیدار تایپ کنید...' : 'مثلاً: شرکت مهندسی آذرخش'}
          className={`w-full py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600 ${
            sepidarAvailable ? 'pl-9 pr-3' : 'px-3'
          }`}
        />
        {sepidarAvailable && (
          <span className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none">
            {loading ? <Loader2 className="w-4 h-4 animate-spin text-blue-600" /> : <Search className="w-4 h-4" />}
          </span>
        )}
      </div>

      {sepidarAvailable && open && (
        <div className="absolute z-30 mt-1 w-full bg-white border border-slate-200 rounded-lg shadow-lg max-h-56 overflow-y-auto">
          {errorText ? (
            <div className="p-3 text-xs text-red-600">{errorText}</div>
          ) : loading && options.length === 0 ? (
            <div className="p-3 text-xs text-slate-500">در حال جستجو در سپیدار...</div>
          ) : options.length === 0 ? (
            <div className="p-3 text-xs text-slate-500">
              مشتری مطابقی در سپیدار یافت نشد؛ می‌توانید نام را به‌صورت دستی ثبت کنید.
            </div>
          ) : (
            <ul className="divide-y divide-slate-100">
              {options.map((c) => (
                <li key={c.id}>
                  <button
                    type="button"
                    onClick={() => {
                      onSelectCustomer(c);
                      setOpen(false);
                    }}
                    className="w-full px-3 py-2 text-right hover:bg-blue-50 transition-colors cursor-pointer flex items-center justify-between gap-2"
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-slate-900 truncate">{c.title}</div>
                      <div className="text-[11px] text-slate-500 flex items-center gap-2 mt-0.5">
                        {c.code && <span className="font-mono">کد: {c.code}</span>}
                        {(c.mobile || c.phoneNumber) && (
                          <span className="font-mono" dir="ltr">{c.mobile || c.phoneNumber}</span>
                        )}
                      </div>
                    </div>
                    <span className="text-[11px] text-blue-700 font-medium shrink-0">انتخاب</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
};

interface SepidarItemPickerProps {
  token: string;
  amountUnit: SepidarAmountUnit;
  selectedItems: SepidarOrderLineItem[];
  onChangeItems: (nextItems: SepidarOrderLineItem[]) => void;
}

export const SepidarItemPicker: React.FC<SepidarItemPickerProps> = ({
  token,
  amountUnit,
  selectedItems,
  onChangeItems,
}) => {
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [options, setOptions] = useState<SepidarItemOption[]>([]);
  const [errorText, setErrorText] = useState('');
  const wrapperRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    function handleOutside(e: MouseEvent) {
      if (wrapperRef.current && !wrapperRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    }
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, []);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    const timer = window.setTimeout(async () => {
      setLoading(true);
      setErrorText('');
      try {
        const q = encodeURIComponent(query.trim());
        const res = await apiRequest<{ items: SepidarItemOption[]; available: boolean }>(
          `/api/sepidar/lookup/items?q=${q}`,
          { token },
        );
        if (!cancelled) setOptions(res.items || []);
      } catch (err) {
        if (!cancelled) {
          setOptions([]);
          setErrorText((err as Error).message);
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }, 250);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [open, query, token]);

  function addItem(item: SepidarItemOption) {
    const existingIdx = selectedItems.findIndex((it) => it.itemId === item.id);
    if (existingIdx >= 0) {
      const next = selectedItems.map((it, idx) =>
        idx === existingIdx ? { ...it, quantity: it.quantity + 1 } : it,
      );
      onChangeItems(next);
    } else {
      onChangeItems([
        ...selectedItems,
        {
          itemId: item.id,
          code: item.code,
          title: item.title,
          quantity: 1,
          unitPriceToman: item.priceToman ?? 0,
          sepidarPriceRaw: item.price,
          inventory: item.totalInventory,
        },
      ]);
    }
    setQuery('');
    setOpen(false);
  }

  function updateItem(itemId: number, patch: Partial<Pick<SepidarOrderLineItem, 'quantity' | 'unitPriceToman'>>) {
    onChangeItems(
      selectedItems.map((it) => (it.itemId === itemId ? { ...it, ...patch } : it)),
    );
  }

  function removeItem(itemId: number) {
    onChangeItems(selectedItems.filter((it) => it.itemId !== itemId));
  }

  return (
    <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3 space-y-3">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-800">
          <Package className="w-4 h-4 text-blue-700" />
          <span>انتخاب کالا و قیمت از سپیدار</span>
        </div>
        <span className="text-[11px] text-slate-500">
          {amountUnit === 'RIAL' ? 'قیمت‌های ریالی سپیدار خودکار به تومان تبدیل می‌شوند' : 'واحد قیمت: تومان'}
        </span>
      </div>

      <div ref={wrapperRef} className="relative">
        <div className="relative">
          <input
            type="text"
            value={query}
            onFocus={() => setOpen(true)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') setOpen(false);
            }}
            onChange={(e) => {
              setQuery(e.target.value);
              setOpen(true);
            }}
            placeholder="نام، کد یا بارکد کالا را در سپیدار جستجو کنید..."
            className="w-full pr-3 pl-9 py-2 text-xs bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
          />
          <span className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none">
            {loading ? <Loader2 className="w-3.5 h-3.5 animate-spin text-blue-600" /> : <Search className="w-3.5 h-3.5" />}
          </span>
        </div>

        {open && (
          <div className="absolute z-30 mt-1 w-full bg-white border border-slate-200 rounded-lg shadow-lg max-h-56 overflow-y-auto">
            {errorText ? (
              <div className="p-3 text-xs text-red-600">{errorText}</div>
            ) : loading && options.length === 0 ? (
              <div className="p-3 text-xs text-slate-500">در حال دریافت کالاها و قیمت از سپیدار...</div>
            ) : options.length === 0 ? (
              <div className="p-3 text-xs text-slate-500">کالایی با این عبارت در سپیدار یافت نشد.</div>
            ) : (
              <ul className="divide-y divide-slate-100">
                {options.map((item) => (
                  <li key={item.id}>
                    <button
                      type="button"
                      onClick={() => addItem(item)}
                      className="w-full px-3 py-2 text-right hover:bg-blue-50 transition-colors cursor-pointer flex items-center justify-between gap-2"
                    >
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-slate-900 truncate">{item.title}</div>
                        <div className="text-[11px] text-slate-500 flex flex-wrap items-center gap-x-3 gap-y-0.5 mt-0.5">
                          {item.code && <span className="font-mono">کد: {item.code}</span>}
                          <span>موجودی: {toPersianDigits(item.totalInventory)}</span>
                          {item.priceToman !== null ? (
                            <span className="text-emerald-700 font-medium tabular-nums">
                              {toPersianDigits(item.priceToman.toLocaleString('en-US'))} تومان
                              {amountUnit === 'RIAL' && item.price !== null && (
                                <span className="text-slate-400 font-normal">
                                  {' '}({toPersianDigits(item.price.toLocaleString('en-US'))} ریال)
                                </span>
                              )}
                            </span>
                          ) : (
                            <span className="text-amber-700">بدون قیمت در سپیدار</span>
                          )}
                        </div>
                      </div>
                      <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-blue-700 shrink-0">
                        <Plus className="w-3.5 h-3.5" />
                        افزودن
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </div>

      {selectedItems.length > 0 && (
        <div className="overflow-x-auto bg-white border border-slate-200 rounded-lg">
          <table className="w-full text-right text-xs border-collapse">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                <th className="py-2 px-2.5 font-medium">کالا</th>
                <th className="py-2 px-2 font-medium w-20">تعداد</th>
                <th className="py-2 px-2 font-medium w-32">فی (تومان)</th>
                <th className="py-2 px-2 font-medium w-28">جمع</th>
                <th className="py-2 px-1.5 w-8" />
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {selectedItems.map((it) => {
                const lineTotal = Math.round(Math.max(0, it.quantity) * Math.max(0, it.unitPriceToman));
                return (
                  <tr key={it.itemId}>
                    <td className="py-2 px-2.5">
                      <div className="font-medium text-slate-900">{it.title}</div>
                      {it.code && <div className="text-[11px] font-mono text-slate-400">کد {it.code}</div>}
                    </td>
                    <td className="py-2 px-2">
                      <input
                        type="number"
                        min={1}
                        aria-label={`تعداد ${it.title}`}
                        value={it.quantity}
                        onChange={(e) => {
                          const nextQty = Math.max(1, Number(e.target.value) || 1);
                          updateItem(it.itemId, { quantity: nextQty });
                        }}
                        className="w-16 px-2 py-1 text-xs border border-slate-300 rounded tabular-nums text-center"
                      />
                    </td>
                    <td className="py-2 px-2">
                      <input
                        type="number"
                        min={0}
                        aria-label={`قیمت واحد ${it.title}`}
                        value={it.unitPriceToman}
                        onChange={(e) => {
                          const nextPrice = Math.max(0, Number(e.target.value) || 0);
                          updateItem(it.itemId, { unitPriceToman: nextPrice });
                        }}
                        className="w-28 px-2 py-1 text-xs border border-slate-300 rounded tabular-nums"
                      />
                    </td>
                    <td className="py-2 px-2 font-semibold text-slate-900 tabular-nums whitespace-nowrap">
                      {toPersianDigits(lineTotal.toLocaleString('en-US'))}
                    </td>
                    <td className="py-2 px-1.5 text-center">
                      <button
                        type="button"
                        onClick={() => removeItem(it.itemId)}
                        aria-label={`حذف ${it.title}`}
                        className="p-1 text-slate-400 hover:text-red-600 rounded cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
};
