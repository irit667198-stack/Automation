import React, { useEffect, useRef, useState } from 'react';
import { Loader2, Package, Plus, Search, Trash2 } from 'lucide-react';
import { toPersianDigits, type OrderLineItem } from '../shared/workflow';
import {
  formatThousandsInput,
  parseAmountInput,
  type SepidarAmountUnit,
  type SepidarOrderLineItem,
} from '../shared/sepidar';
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
  sepidarAvailable: boolean;
  amountUnit: SepidarAmountUnit;
  selectedItems: SepidarOrderLineItem[];
  onChangeItems: (nextItems: SepidarOrderLineItem[]) => void;
}

export const SepidarItemPicker: React.FC<SepidarItemPickerProps> = ({
  token,
  sepidarAvailable,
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
  const manualIdRef = useRef(-1);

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
  }, [sepidarAvailable, open, query, token]);

  function addItemFromSepidar(item: SepidarItemOption) {
    const existingIdx = selectedItems.findIndex((it) => it.itemId === item.id);
    if (existingIdx >= 0) {
      onChangeItems(
        selectedItems.map((it, idx) =>
          idx === existingIdx ? { ...it, quantity: it.quantity + 1 } : it,
        ),
      );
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

  function addManualRow() {
    const id = manualIdRef.current;
    manualIdRef.current -= 1;
    onChangeItems([
      ...selectedItems,
      {
        itemId: id,
        code: '',
        title: '',
        quantity: 1,
        unitPriceToman: 0,
        sepidarPriceRaw: null,
        inventory: 0,
      },
    ]);
  }

  function updateItem(
    itemId: number,
    patch: Partial<Pick<SepidarOrderLineItem, 'title' | 'quantity' | 'unitPriceToman'>>,
  ) {
    onChangeItems(
      selectedItems.map((it) => (it.itemId === itemId ? { ...it, ...patch } : it)),
    );
  }

  function removeItem(itemId: number) {
    onChangeItems(selectedItems.filter((it) => it.itemId !== itemId));
  }

  const grandTotal = selectedItems.reduce(
    (sum, it) => sum + Math.round(Math.max(0, it.quantity) * Math.max(0, it.unitPriceToman)),
    0,
  );

  return (
    <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-800">
          <Package className="w-4 h-4 text-blue-700" />
          <span>اقلام پیش‌فاکتور (مشابه جدول فاکتور)</span>
        </div>
        <button
          type="button"
          onClick={addManualRow}
          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-slate-300 bg-white hover:bg-slate-100 text-[11px] font-semibold text-slate-700 cursor-pointer"
        >
          <Plus className="w-3.5 h-3.5" />
          افزودن ردیف دستی
        </button>
      </div>

      {sepidarAvailable && (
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
              placeholder="نام، کد یا بارکد کالا را برای وارد کردن از سپیدار جستجو کنید..."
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
                        onClick={() => addItemFromSepidar(item)}
                        className="w-full px-3 py-2 text-right hover:bg-blue-50 transition-colors cursor-pointer flex items-center justify-between gap-2"
                      >
                        <div className="min-w-0">
                          <div className="text-xs font-semibold text-slate-900 truncate">{item.title}</div>
                          <div className="text-[11px] text-slate-500 flex flex-wrap items-center gap-x-3 gap-y-0.5 mt-0.5">
                            {item.code && <span className="font-mono">کد: {item.code}</span>}
                            <span>موجودی: {toPersianDigits(item.totalInventory)}</span>
                            {item.priceToman !== null ? (
                              <span className="text-emerald-700 font-medium tabular-nums">
                                {formatThousandsInput(item.priceToman)} تومان
                                {amountUnit === 'RIAL' && item.price !== null && (
                                  <span className="text-slate-400 font-normal">
                                    {' '}({formatThousandsInput(item.price)} ریال)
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
      )}

      {selectedItems.length > 0 && (
        <div className="overflow-x-auto bg-white border border-slate-300 rounded-lg">
          <table className="w-full text-right text-xs border-collapse">
            <thead>
              <tr className="bg-slate-100 text-slate-700 border-b border-slate-300">
                <th className="py-2 px-2 font-semibold border-l border-slate-200 w-10 text-center">ردیف</th>
                <th className="py-2 px-2.5 font-semibold border-l border-slate-200">نام کالا</th>
                <th className="py-2 px-2 font-semibold border-l border-slate-200 w-20 text-center">تعداد</th>
                <th className="py-2 px-2 font-semibold border-l border-slate-200 w-36 text-center">قیمت واحد (تومان)</th>
                <th className="py-2 px-2 font-semibold border-l border-slate-200 w-32 text-center">جمع (تومان)</th>
                <th className="py-2 px-1.5 w-9" />
              </tr>
            </thead>
            <tbody>
              {selectedItems.map((it, idx) => {
                const lineTotal = Math.round(Math.max(0, it.quantity) * Math.max(0, it.unitPriceToman));
                return (
                  <tr key={it.itemId} className="border-b border-slate-200 last:border-b-0">
                    <td className="py-2 px-2 text-center font-mono text-slate-500 border-l border-slate-200">
                      {toPersianDigits(idx + 1)}
                    </td>
                    <td className="py-1.5 px-2 border-l border-slate-200">
                      <input
                        type="text"
                        aria-label={`نام کالا ردیف ${idx + 1}`}
                        value={it.title}
                        onChange={(e) => updateItem(it.itemId, { title: e.target.value })}
                        placeholder="نام کالا..."
                        className="w-full min-w-[140px] px-2 py-1 text-xs border border-slate-200 rounded bg-slate-50/60 focus:bg-white focus:outline-none focus:ring-1 focus:ring-blue-500"
                      />
                      {it.code && <div className="text-[10px] font-mono text-slate-400 mt-0.5 pr-1">کد {it.code}</div>}
                    </td>
                    <td className="py-1.5 px-2 border-l border-slate-200 text-center">
                      <input
                        type="number"
                        min={1}
                        aria-label={`تعداد ${it.title || idx + 1}`}
                        value={it.quantity}
                        onChange={(e) => {
                          const nextQty = Math.max(1, Number(e.target.value) || 1);
                          updateItem(it.itemId, { quantity: nextQty });
                        }}
                        className="w-16 px-2 py-1 text-xs border border-slate-200 rounded tabular-nums text-center bg-slate-50/60 focus:bg-white focus:outline-none focus:ring-1 focus:ring-blue-500"
                      />
                    </td>
                    <td className="py-1.5 px-2 border-l border-slate-200">
                      <input
                        type="text"
                        inputMode="numeric"
                        dir="ltr"
                        aria-label={`قیمت واحد ${it.title || idx + 1}`}
                        value={it.unitPriceToman > 0 ? formatThousandsInput(it.unitPriceToman) : ''}
                        onChange={(e) => {
                          updateItem(it.itemId, { unitPriceToman: parseAmountInput(e.target.value) });
                        }}
                        placeholder="0"
                        className="w-full px-2 py-1 text-xs font-mono border border-slate-200 rounded tabular-nums text-left bg-slate-50/60 focus:bg-white focus:outline-none focus:ring-1 focus:ring-blue-500"
                      />
                    </td>
                    <td className="py-2 px-2 border-l border-slate-200 font-semibold text-slate-900 tabular-nums text-left font-mono whitespace-nowrap" dir="ltr">
                      {formatThousandsInput(lineTotal) || '0'}
                    </td>
                    <td className="py-1.5 px-1.5 text-center">
                      <button
                        type="button"
                        onClick={() => removeItem(it.itemId)}
                        aria-label={`حذف ${it.title || idx + 1}`}
                        className="p-1 text-slate-400 hover:text-red-600 rounded cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
            <tfoot>
              <tr className="bg-slate-50 border-t border-slate-300">
                <td colSpan={4} className="py-2 px-3 font-bold text-slate-800 border-l border-slate-200">
                  جمع کل اقلام (تومان)
                </td>
                <td className="py-2 px-2 font-bold text-blue-800 tabular-nums text-left font-mono whitespace-nowrap border-l border-slate-200" dir="ltr">
                  {formatThousandsInput(grandTotal) || '0'}
                </td>
                <td />
              </tr>
            </tfoot>
          </table>
        </div>
      )}
    </div>
  );
};

interface OrderLineItemsTableProps {
  items: OrderLineItem[];
  totalAmount?: number;
}

export const OrderLineItemsTable: React.FC<OrderLineItemsTableProps> = ({ items, totalAmount }) => {
  if (!items || items.length === 0) return null;
  const computedTotal = items.reduce(
    (sum, it) => sum + Math.round(Math.max(0, it.quantity) * Math.max(0, it.unitPrice)),
    0,
  );
  const displayTotal = typeof totalAmount === 'number' && totalAmount > 0 ? totalAmount : computedTotal;

  return (
    <div className="overflow-x-auto border border-slate-300 rounded-lg bg-white">
      <table className="w-full text-right text-xs border-collapse">
        <thead>
          <tr className="bg-slate-100 text-slate-700 border-b border-slate-300">
            <th className="py-2 px-2 font-semibold border-l border-slate-200 w-10 text-center">ردیف</th>
            <th className="py-2 px-3 font-semibold border-l border-slate-200">نام کالا</th>
            <th className="py-2 px-2 font-semibold border-l border-slate-200 w-16 text-center">تعداد</th>
            <th className="py-2 px-3 font-semibold border-l border-slate-200 w-32 text-left">قیمت واحد (تومان)</th>
            <th className="py-2 px-3 font-semibold w-32 text-left">جمع (تومان)</th>
          </tr>
        </thead>
        <tbody>
          {items.map((it, idx) => {
            const lineTotal = Math.round(Math.max(0, it.quantity) * Math.max(0, it.unitPrice));
            return (
              <tr key={`${it.title}-${idx}`} className="border-b border-slate-200 last:border-b-0">
                <td className="py-2 px-2 text-center font-mono text-slate-500 border-l border-slate-200">
                  {toPersianDigits(idx + 1)}
                </td>
                <td className="py-2 px-3 font-medium text-slate-900 border-l border-slate-200">
                  {it.title}
                  {it.code && <span className="text-[10px] font-mono text-slate-400 mr-1.5">(کد {it.code})</span>}
                </td>
                <td className="py-2 px-2 text-center font-mono tabular-nums text-slate-800 border-l border-slate-200">
                  {toPersianDigits(it.quantity)}
                </td>
                <td className="py-2 px-3 text-left font-mono tabular-nums text-slate-700 border-l border-slate-200" dir="ltr">
                  {formatThousandsInput(it.unitPrice) || '0'}
                </td>
                <td className="py-2 px-3 text-left font-mono font-semibold tabular-nums text-slate-900" dir="ltr">
                  {formatThousandsInput(lineTotal) || '0'}
                </td>
              </tr>
            );
          })}
        </tbody>
        <tfoot>
          <tr className="bg-slate-50 border-t border-slate-300">
            <td colSpan={4} className="py-2 px-3 font-bold text-slate-800 border-l border-slate-200">
              مبلغ کل (تومان)
            </td>
            <td className="py-2 px-3 text-left font-mono font-bold tabular-nums text-blue-800" dir="ltr">
              {formatThousandsInput(displayTotal) || '0'}
            </td>
          </tr>
        </tfoot>
      </table>
    </div>
  );
};
