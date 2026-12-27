import {
  Expense,
  UserBalance,
  DebtSettlement,
  SettlementConfirmation,
  OpenSettlementSummary,
  GroupedPastSettlement,
  DirectCredit,
} from '@/types';
import { supabase, isSupabaseConfigured } from './supabase';
import { EXPENSE_USERS } from './constants';
import { format, parseISO } from 'date-fns';
import { de } from 'date-fns/locale';

const LOCAL_EXPENSES_KEY = 'katzen_expenses_v1';
const LOCAL_SETTLEMENTS_KEY = 'katzen_settlements_v1';

// Fetch all expenses
export async function fetchExpenses(): Promise<Expense[]> {
  if (isSupabaseConfigured && supabase) {
    try {
      const { data, error } = await supabase
        .from('expenses')
        .select('*')
        .order('created_at', { ascending: false });

      if (!error && data) {
        return data as Expense[];
      }
    } catch (e) {
      console.error('Supabase expenses fetch error:', e);
    }
  }

  if (typeof window !== 'undefined') {
    try {
      const saved = localStorage.getItem(LOCAL_EXPENSES_KEY);
      if (saved) return JSON.parse(saved);
    } catch (e) {
      console.error(e);
    }
  }

  return [];
}

// Add new expense
export async function addExpense(params: {
  paid_by: string;
  amount: number;
  description: string;
  customDate?: string;
}): Promise<Expense> {
  const newExpense: Expense = {
    id: `exp_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
    created_at: params.customDate || new Date().toISOString(),
    paid_by: params.paid_by,
    amount: Number(params.amount.toFixed(2)),
    description: params.description.trim() || 'Katzen-Bedarf',
  };

  if (isSupabaseConfigured && supabase) {
    try {
      const { data, error } = await supabase
        .from('expenses')
        .insert([newExpense])
        .select()
        .single();

      if (!error && data) {
        return data as Expense;
      }
    } catch (e) {
      console.error('Supabase expense insert error:', e);
    }
  }

  if (typeof window !== 'undefined') {
    try {
      const current = await fetchExpenses();
      const updated = [newExpense, ...current];
      localStorage.setItem(LOCAL_EXPENSES_KEY, JSON.stringify(updated));
    } catch (e) {
      console.error(e);
    }
  }

  return newExpense;
}

// Remove expense
export async function removeExpense(id: string): Promise<void> {
  if (isSupabaseConfigured && supabase) {
    try {
      await supabase.from('expenses').delete().eq('id', id);
    } catch (e) {
      console.error(e);
    }
  }

  if (typeof window !== 'undefined') {
    try {
      const current = await fetchExpenses();
      const filtered = current.filter((item) => item.id !== id);
      localStorage.setItem(LOCAL_EXPENSES_KEY, JSON.stringify(filtered));
    } catch (e) {
      console.error(e);
    }
  }
}

// Fetch confirmed settlement payments
export async function fetchSettlementConfirmations(): Promise<SettlementConfirmation[]> {
  if (isSupabaseConfigured && supabase) {
    try {
      const { data, error } = await supabase
        .from('settlements')
        .select('*')
        .order('created_at', { ascending: false });

      if (!error && data) {
        return data as SettlementConfirmation[];
      }
    } catch (e) {
      console.error('Supabase settlements fetch error:', e);
    }
  }

  if (typeof window !== 'undefined') {
    try {
      const saved = localStorage.getItem(LOCAL_SETTLEMENTS_KEY);
      if (saved) return JSON.parse(saved);
    } catch (e) {
      console.error(e);
    }
  }

  return [];
}

// Confirm that money has been transferred / received
export async function confirmSettlementPayment(params: {
  month: string;
  from_user: string;
  to_user: string;
  amount: number;
}): Promise<SettlementConfirmation> {
  const newConfirmation: SettlementConfirmation = {
    id: `settle_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
    created_at: new Date().toISOString(),
    month: params.month,
    from_user: params.from_user,
    to_user: params.to_user,
    amount: Number(params.amount.toFixed(2)),
  };

  if (isSupabaseConfigured && supabase) {
    try {
      const { data, error } = await supabase
        .from('settlements')
        .insert([newConfirmation])
        .select()
        .single();

      if (!error && data) {
        return data as SettlementConfirmation;
      }
    } catch (e) {
      console.error('Supabase settlement insert error:', e);
    }
  }

  if (typeof window !== 'undefined') {
    try {
      const current = await fetchSettlementConfirmations();
      const updated = [newConfirmation, ...current];
      localStorage.setItem(LOCAL_SETTLEMENTS_KEY, JSON.stringify(updated));
    } catch (e) {
      console.error(e);
    }
  }

  return newConfirmation;
}

// Delete confirmation (undo)
export async function removeSettlementConfirmation(id: string): Promise<void> {
  if (isSupabaseConfigured && supabase) {
    try {
      await supabase.from('settlements').delete().eq('id', id);
    } catch (e) {
      console.error(e);
    }
  }

  if (typeof window !== 'undefined') {
    try {
      const current = await fetchSettlementConfirmations();
      const filtered = current.filter((item) => item.id !== id);
      localStorage.setItem(LOCAL_SETTLEMENTS_KEY, JSON.stringify(filtered));
    } catch (e) {
      console.error(e);
    }
  }
}

// Check if a settlement record is a direct credit / advance payment
export function isCreditRecord(record: SettlementConfirmation): boolean {
  return record.month === 'credit' || record.month.startsWith('credit|');
}

// Parse note from a credit record's month field ("credit" or "credit|...")
export function getCreditNote(record: SettlementConfirmation): string {
  if (record.month.startsWith('credit|')) {
    return record.month.slice('credit|'.length);
  }
  return '';
}

// Add a direct credit / advance payment (e.g. Wiame gave Latif 40 EUR)
export async function addDirectCredit(params: {
  from_user: string;
  to_user: string;
  amount: number;
  note?: string;
}): Promise<SettlementConfirmation> {
  const cleanNote = (params.note || '').trim();
  const monthTag = cleanNote ? `credit|${cleanNote}` : 'credit';

  const newCredit: SettlementConfirmation = {
    id: `credit_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
    created_at: new Date().toISOString(),
    month: monthTag,
    from_user: params.from_user,
    to_user: params.to_user,
    amount: Number(params.amount.toFixed(2)),
  };

  if (isSupabaseConfigured && supabase) {
    try {
      const { data, error } = await supabase
        .from('settlements')
        .insert([newCredit])
        .select()
        .single();

      if (!error && data) {
        return data as SettlementConfirmation;
      }
    } catch (e) {
      console.error('Supabase credit insert error:', e);
    }
  }

  if (typeof window !== 'undefined') {
    try {
      const current = await fetchSettlementConfirmations();
      const updated = [newCredit, ...current];
      localStorage.setItem(LOCAL_SETTLEMENTS_KEY, JSON.stringify(updated));
    } catch (e) {
      console.error(e);
    }
  }

  return newCredit;
}

export interface MonthlySettlementResult {
  total: number;
  perPerson: number;
  balances: UserBalance[];
  openSettlements: DebtSettlement[];
  paidSettlements: DebtSettlement[];
}

// Raw pairwise calculation for a single month (before confirmations or credits)
function calculateMonthRawSettlements(
  expenses: Expense[],
  monthKey: string
): {
  total: number;
  perPerson: number;
  balances: UserBalance[];
  rawSettlements: DebtSettlement[];
} {
  const total = Number(expenses.reduce((sum, e) => sum + Number(e.amount), 0).toFixed(2));
  const memberCount = EXPENSE_USERS.length;
  const perPerson = memberCount > 0 ? Number((total / memberCount).toFixed(2)) : 0;

  const paidMap: Record<string, number> = {};
  for (const user of EXPENSE_USERS) {
    paidMap[user] = 0;
  }

  for (const exp of expenses) {
    if (paidMap[exp.paid_by] !== undefined) {
      paidMap[exp.paid_by] += Number(exp.amount);
    }
  }

  const balances: UserBalance[] = EXPENSE_USERS.map((user) => {
    const paid = Number(paidMap[user].toFixed(2));
    const balance = Number((paid - perPerson).toFixed(2));
    return {
      userName: user,
      paid,
      share: perPerson,
      balance,
    };
  });

  const debtors: { user: string; amount: number }[] = [];
  const creditors: { user: string; amount: number }[] = [];

  for (const b of balances) {
    if (b.balance < -0.01) {
      debtors.push({ user: b.userName, amount: Math.abs(b.balance) });
    } else if (b.balance > 0.01) {
      creditors.push({ user: b.userName, amount: b.balance });
    }
  }

  const rawSettlements: DebtSettlement[] = [];
  let dIdx = 0;
  let cIdx = 0;

  while (dIdx < debtors.length && cIdx < creditors.length) {
    const debtor = debtors[dIdx];
    const creditor = creditors[cIdx];

    const settledAmount = Math.min(debtor.amount, creditor.amount);

    if (settledAmount > 0.01) {
      rawSettlements.push({
        id: `${monthKey}_${debtor.user}_${creditor.user}`,
        month: monthKey,
        from: debtor.user,
        to: creditor.user,
        amount: Number(settledAmount.toFixed(2)),
      });
    }

    debtor.amount -= settledAmount;
    creditor.amount -= settledAmount;

    if (debtor.amount <= 0.01) dIdx++;
    if (creditor.amount <= 0.01) cIdx++;
  }

  return { total, perPerson, balances, rawSettlements };
}

// Unified ledger across ALL months: applies manual confirmations and rolling direct credits chronologically
export function calculateAllLedger(
  allExpenses: Expense[],
  allSettlementRecords: SettlementConfirmation[] = [],
  referenceDate: Date = new Date()
): {
  monthsMap: Map<string, MonthlySettlementResult>;
  openSettlements: OpenSettlementSummary[];
  credits: DirectCredit[];
} {
  const currentRealMonthKey = format(referenceDate, 'yyyy-MM');

  const confirmations = allSettlementRecords.filter((s) => !isCreditRecord(s));
  const creditRecords = allSettlementRecords
    .filter((s) => isCreditRecord(s))
    .slice()
    .sort((a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime());

  const creditStates: DirectCredit[] = creditRecords.map((rec) => ({
    id: rec.id,
    created_at: rec.created_at,
    from_user: rec.from_user,
    to_user: rec.to_user,
    amount: Number(Number(rec.amount).toFixed(2)),
    note: getCreditNote(rec),
    usedAmount: 0,
    remainingAmount: Number(Number(rec.amount).toFixed(2)),
  }));

  const consumeCredit = (fromUser: string, toUser: string, needed: number): number => {
    if (needed <= 0.01) return 0;
    let remainingNeed = needed;
    let totalTaken = 0;

    for (const c of creditStates) {
      if (
        c.from_user === fromUser &&
        c.to_user === toUser &&
        c.remainingAmount > 0.01 &&
        remainingNeed > 0.01
      ) {
        const take = Math.min(c.remainingAmount, remainingNeed);
        c.usedAmount = Number((c.usedAmount + take).toFixed(2));
        c.remainingAmount = Number((c.remainingAmount - take).toFixed(2));
        remainingNeed = Number((remainingNeed - take).toFixed(2));
        totalTaken = Number((totalTaken + take).toFixed(2));
      }
    }

    return totalTaken;
  };

  // Group expenses by yyyy-MM and iterate chronologically
  const expensesByMonth = new Map<string, Expense[]>();
  for (const exp of allExpenses) {
    try {
      const m = format(parseISO(exp.created_at), 'yyyy-MM');
      if (!m) continue;
      const list = expensesByMonth.get(m);
      if (list) list.push(exp);
      else expensesByMonth.set(m, [exp]);
    } catch {
      // ignore invalid dates
    }
  }

  const sortedMonths = Array.from(expensesByMonth.keys()).sort();
  const monthsMap = new Map<string, MonthlySettlementResult>();
  const allOpen: OpenSettlementSummary[] = [];

  for (const monthKey of sortedMonths) {
    const monthExpenses = expensesByMonth.get(monthKey) || [];
    const { total, perPerson, balances, rawSettlements } = calculateMonthRawSettlements(
      monthExpenses,
      monthKey
    );

    const monthConfirmations = confirmations.filter((c) => c.month === monthKey);
    const openSettlements: DebtSettlement[] = [];
    const paidSettlements: DebtSettlement[] = [];

    for (const item of rawSettlements) {
      const foundConf = monthConfirmations.find(
        (c) => c.from_user === item.from && c.to_user === item.to
      );

      if (foundConf) {
        const cashPaid = Number(Number(foundConf.amount).toFixed(2));
        const uncovered = Number(Math.max(0, item.amount - cashPaid).toFixed(2));
        const creditUsed = uncovered > 0.02 ? consumeCredit(item.from, item.to, uncovered) : 0;

        paidSettlements.push({
          ...item,
          id: foundConf.id,
          amount: cashPaid,
          originalAmount: item.amount,
          creditUsed,
          isPaid: true,
          paid_at: foundConf.created_at,
        });
      } else {
        const creditUsed = consumeCredit(item.from, item.to, item.amount);
        const remainingOpen = Number(Math.max(0, item.amount - creditUsed).toFixed(2));

        if (remainingOpen <= 0.01) {
          paidSettlements.push({
            ...item,
            amount: 0,
            originalAmount: item.amount,
            creditUsed: item.amount,
            isCoveredByCredit: true,
            isPaid: true,
          });
        } else {
          openSettlements.push({
            ...item,
            amount: remainingOpen,
            originalAmount: item.amount,
            creditUsed,
            isPaid: false,
          });
        }
      }
    }

    monthsMap.set(monthKey, {
      total,
      perPerson,
      balances,
      openSettlements,
      paidSettlements,
    });

    let monthLabel = monthKey;
    try {
      monthLabel = format(parseISO(`${monthKey}-01T00:00:00`), 'MMMM yyyy', { locale: de });
    } catch {
      monthLabel = monthKey;
    }

    const isPastMonth = monthKey < currentRealMonthKey;
    const isCurrentMonth = monthKey === currentRealMonthKey;

    for (const item of openSettlements) {
      allOpen.push({
        ...item,
        monthLabel,
        isPastMonth,
        isCurrentMonth,
      });
    }
  }

  // Return credits newest-first for UI display
  const creditsDesc = creditStates.slice().reverse();

  return {
    monthsMap,
    openSettlements: allOpen,
    credits: creditsDesc,
  };
}

// Get empty month fallback summary
export function getEmptyMonthlySettlement(): MonthlySettlementResult {
  return {
    total: 0,
    perPerson: 0,
    balances: EXPENSE_USERS.map((user) => ({
      userName: user,
      paid: 0,
      share: 0,
      balance: 0,
    })),
    openSettlements: [],
    paidSettlements: [],
  };
}

// Group open past-month settlements by counterparty person so multiple unpaid months are summed cleanly
export function groupOpenSettlementsByPerson(
  items: OpenSettlementSummary[],
  keyField: 'from' | 'to'
): GroupedPastSettlement[] {
  const map = new Map<string, GroupedPastSettlement>();

  for (const item of items) {
    const person = item[keyField];
    const existing = map.get(person);
    if (existing) {
      existing.totalAmount = Number((existing.totalAmount + item.amount).toFixed(2));
      existing.items.push(item);
    } else {
      map.set(person, {
        person,
        totalAmount: Number(item.amount.toFixed(2)),
        items: [item],
      });
    }
  }

  return Array.from(map.values());
}
