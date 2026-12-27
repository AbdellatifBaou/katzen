export type FeedingType = 'nass' | 'trocken' | 'leckerli' | 'klo' | 'medizin';

export interface FeedingLog {
  id: string;
  created_at: string;
  user_name: string;
  type: FeedingType;
}

export interface Expense {
  id: string;
  created_at: string;
  paid_by: string;
  amount: number;
  description: string;
}

export interface DebtSettlement {
  id: string;
  month: string; // e.g. "2026-10"
  from: string;
  to: string;
  amount: number;
  originalAmount?: number;
  creditUsed?: number;
  isCoveredByCredit?: boolean;
  isPaid?: boolean;
  paid_at?: string;
}

export interface DirectCredit {
  id: string;
  created_at: string;
  from_user: string;
  to_user: string;
  amount: number;
  note: string;
  usedAmount: number;
  remainingAmount: number;
}

export interface OpenSettlementSummary extends DebtSettlement {
  monthLabel: string;
  isPastMonth: boolean;
  isCurrentMonth: boolean;
}

export interface GroupedPastSettlement {
  person: string;
  totalAmount: number;
  items: OpenSettlementSummary[];
}

export interface SettlementConfirmation {
  id: string;
  created_at: string;
  month: string; // "2026-10"
  from_user: string;
  to_user: string;
  amount: number;
}

export interface UserBalance {
  userName: string;
  paid: number;
  share: number;
  balance: number; // positive = gets back, negative = owes
}

export interface NoticeMessage {
  id: string;
  created_at: string;
  user_name: string;
  message: string;
}
