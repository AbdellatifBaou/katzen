'use client';

import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { FeedingLog, FeedingType, Expense, SettlementConfirmation, NoticeMessage, GroupedPastSettlement, DirectCredit } from '@/types';
import { USERS, EXPENSE_USERS, CAT_NAMES, USER_PINS } from '@/lib/constants';
import { fetchFeedings, addFeeding, removeFeeding, updateFeedingTime } from '@/lib/feedingStore';
import { fetchLatestNotice, postNotice, deleteNotice } from '@/lib/noticeStore';
import {
  fetchExpenses,
  addExpense,
  removeExpense,
  fetchSettlementConfirmations,
  confirmSettlementPayment,
  removeSettlementConfirmation,
  addDirectCredit,
  calculateAllLedger,
  getEmptyMonthlySettlement,
  groupOpenSettlementsByPerson,
} from '@/lib/expenseStore';
import { supabase, isSupabaseConfigured } from '@/lib/supabase';
import { format, isToday, isYesterday, parseISO, differenceInDays, addMonths, subMonths } from 'date-fns';
import { de } from 'date-fns/locale';
import confetti from 'canvas-confetti';
import { playMeowSound } from '@/lib/sound';
import {
  Plus,
  Trash2,
  X,
  RotateCcw,
  Volume2,
  VolumeX,
  Receipt,
  ArrowRight,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Check,
  Undo2,
  LogOut,
  Lock,
  User,
  Delete,
  ShieldCheck,
  Bell,
  AlertTriangle,
  Edit3,
  Clock,
  Wallet,
} from 'lucide-react';

export default function SimpleCatFeeder() {
  // Auth state (PIN Login)
  const [currentUser, setCurrentUser] = useState<string | null>(null);
  const [pinInput, setPinInput] = useState('');
  const [pinError, setPinError] = useState(false);
  const [isAuthLoading, setIsAuthLoading] = useState(true);

  // Tabs
  const [activeTab, setActiveTab] = useState<'feeding' | 'expenses'>('feeding');

  // Feeding state
  const [feedings, setFeedings] = useState<FeedingLog[]>([]);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [editingFeeding, setEditingFeeding] = useState<FeedingLog | null>(null);
  const [editFeedingDateTime, setEditFeedingDateTime] = useState('');
  const [isSavingFeedingTime, setIsSavingFeedingTime] = useState(false);

  // Bulletin / Notice banner state
  const [latestNotice, setLatestNotice] = useState<NoticeMessage | null>(null);
  const [isNoticeModalOpen, setIsNoticeModalOpen] = useState(false);
  const [noticeInput, setNoticeInput] = useState('');
  const [isNoticeSubmitting, setIsNoticeSubmitting] = useState(false);

  // Expenses & Settlement state
  const [expenses, setExpenses] = useState<Expense[]>([]);
  const [settlements, setSettlements] = useState<SettlementConfirmation[]>([]);
  const [selectedMonthDate, setSelectedMonthDate] = useState<Date>(new Date());
  const [isExpenseModalOpen, setIsExpenseModalOpen] = useState(false);
  const [expenseAmount, setExpenseAmount] = useState('');
  const [expenseDesc, setExpenseDesc] = useState('');
  const [expensePayer, setExpensePayer] = useState<string>('Latif');
  const [expenseSubmitting, setExpenseSubmitting] = useState(false);

  // Direct credit / advance modal state
  const [isCreditModalOpen, setIsCreditModalOpen] = useState(false);
  const [creditFromUser, setCreditFromUser] = useState<string>('Wiame');
  const [creditAmount, setCreditAmount] = useState('');
  const [creditNote, setCreditNote] = useState('');
  const [creditSubmitting, setCreditSubmitting] = useState(false);

  // Load saved user & sound settings on mount
  useEffect(() => {
    try {
      const savedUser = localStorage.getItem('katzen_auth_user');
      if (savedUser && USERS.includes(savedUser)) {
        setCurrentUser(savedUser);
        if (EXPENSE_USERS.includes(savedUser)) {
          setExpensePayer(savedUser);
        }
      }
      const savedSound = localStorage.getItem('katzen_sound_enabled');
      if (savedSound !== null) {
        setSoundEnabled(savedSound === 'true');
      }
    } catch {
      // ignore
    } finally {
      setIsAuthLoading(false);
    }
  }, []);

  const toggleSound = () => {
    const next = !soundEnabled;
    setSoundEnabled(next);
    try {
      localStorage.setItem('katzen_sound_enabled', String(next));
    } catch {
      // ignore
    }
    if (next) {
      playMeowSound();
    }
  };

  // Handle PIN Input & Login
  const handlePinDigit = (digit: string) => {
    if (pinInput.length >= 2) return;
    const newPin = pinInput + digit;
    setPinInput(newPin);
    setPinError(false);

    if (newPin.length === 2) {
      const matchedUser = USER_PINS[newPin];
      if (matchedUser) {
        setCurrentUser(matchedUser);
        if (EXPENSE_USERS.includes(matchedUser)) {
          setExpensePayer(matchedUser);
        }
        try {
          localStorage.setItem('katzen_auth_user', matchedUser);
        } catch {
          // ignore
        }
        setPinInput('');
        confetti({
          particleCount: 40,
          spread: 60,
          origin: { y: 0.7 },
        });
      } else {
        setPinError(true);
        setTimeout(() => {
          setPinInput('');
          setPinError(false);
        }, 800);
      }
    }
  };

  const handlePinDelete = () => {
    setPinInput((prev) => prev.slice(0, -1));
    setPinError(false);
  };

  const handleLogout = () => {
    if (confirm('Abmelden / PIN wechseln?')) {
      setCurrentUser(null);
      setPinInput('');
      try {
        localStorage.removeItem('katzen_auth_user');
      } catch {
        // ignore
      }
    }
  };

  // Load all data
  const loadData = useCallback(async () => {
    const feedData = await fetchFeedings();
    const now = new Date();
    const last3DaysData = feedData.filter((item) => {
      try {
        const itemDate = parseISO(item.created_at);
        return differenceInDays(now, itemDate) < 3;
      } catch {
        return false;
      }
    });
    setFeedings(last3DaysData);

    const noticeData = await fetchLatestNotice();
    setLatestNotice(noticeData);

    const expData = await fetchExpenses();
    setExpenses(expData);

    const settData = await fetchSettlementConfirmations();
    setSettlements(settData);
  }, []);

  useEffect(() => {
    loadData();

    if (isSupabaseConfigured && supabase) {
      const channel = supabase
        .channel('realtime_all_tables')
        .on(
          'postgres_changes',
          { event: '*', schema: 'public', table: 'feedings' },
          (payload) => {
            if (payload.eventType === 'INSERT') {
              const newRecord = payload.new as any;
              if (newRecord.type === 'notice') {
                setLatestNotice({
                  id: newRecord.id,
                  created_at: newRecord.created_at,
                  user_name: newRecord.user_name,
                  message: newRecord.notes || '',
                });
              } else {
                setFeedings((prev) => [newRecord as FeedingLog, ...prev.filter((i) => i.id !== newRecord.id)]);
              }
            } else if (payload.eventType === 'DELETE') {
              const delId = (payload.old as { id: string }).id;
              setLatestNotice((prev) => (prev?.id === delId ? null : prev));
              setFeedings((prev) => prev.filter((i) => i.id !== delId));
            } else if (payload.eventType === 'UPDATE') {
              const updated = payload.new as any;
              if (updated.type === 'notice') {
                setLatestNotice({
                  id: updated.id,
                  created_at: updated.created_at,
                  user_name: updated.user_name,
                  message: updated.notes || '',
                });
              } else {
                setFeedings((prev) =>
                  prev
                    .map((item) => (item.id === updated.id ? (updated as FeedingLog) : item))
                    .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime())
                );
              }
            }
          }
        )
        .on(
          'postgres_changes',
          { event: '*', schema: 'public', table: 'expenses' },
          (payload) => {
            if (payload.eventType === 'INSERT') {
              const newRecord = payload.new as Expense;
              setExpenses((prev) => [newRecord, ...prev.filter((i) => i.id !== newRecord.id)]);
            } else if (payload.eventType === 'DELETE') {
              const delId = (payload.old as { id: string }).id;
              setExpenses((prev) => prev.filter((i) => i.id !== delId));
            }
          }
        )
        .on(
          'postgres_changes',
          { event: '*', schema: 'public', table: 'settlements' },
          (payload) => {
            if (payload.eventType === 'INSERT') {
              const newRecord = payload.new as SettlementConfirmation;
              setSettlements((prev) => [newRecord, ...prev.filter((i) => i.id !== newRecord.id)]);
            } else if (payload.eventType === 'DELETE') {
              const delId = (payload.old as { id: string }).id;
              setSettlements((prev) => prev.filter((i) => i.id !== delId));
            }
          }
        )
        .subscribe();

      return () => {
        if (supabase) {
          supabase.removeChannel(channel);
        }
      };
    }
  }, [loadData]);

  // Today's feedings
  const todayFeedings = feedings.filter((f) => {
    try {
      return isToday(parseISO(f.created_at));
    } catch {
      return false;
    }
  });

  const getStats = (type: FeedingType) => {
    const matching = todayFeedings.filter((f) => f.type === type);
    const count = matching.length;
    const last = matching[0];
    let timeStr = '';
    if (last) {
      try {
        timeStr = format(parseISO(last.created_at), 'HH:mm', { locale: de });
      } catch {
        timeStr = '';
      }
    }
    return { count, last, timeStr };
  };

  const nassStats = getStats('nass');
  const trockenStats = getStats('trocken');
  const leckerliStats = getStats('leckerli');
  const kloStats = getStats('klo');
  const medizinStats = getStats('medizin');

  // 1-TAP Instant Feeding/Cleaning with logged-in user!
  const handleInstantFeed = async (type: FeedingType) => {
    if (!currentUser || isSubmitting) return;
    try {
      setIsSubmitting(true);
      const newEntry = await addFeeding(type, currentUser);
      setFeedings((prev) => [newEntry, ...prev.filter((i) => i.id !== newEntry.id)]);

      if (soundEnabled) {
        playMeowSound();
      }

      confetti({
        particleCount: 35,
        spread: 50,
        origin: { y: 0.8 },
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  // Only allowed to delete your own feeding
  const handleDeleteFeeding = async (item: FeedingLog) => {
    if (!currentUser) return;
    if (item.user_name !== currentUser) {
      alert(`Du kannst nur deine eigenen Einträge löschen (${item.user_name}).`);
      return;
    }
    if (confirm('Eintrag löschen?')) {
      await removeFeeding(item.id);
      setFeedings((prev) => prev.filter((i) => i.id !== item.id));
    }
  };

  // Edit feeding time
  const handleOpenEditTime = (item: FeedingLog) => {
    if (!currentUser) return;
    if (item.user_name !== currentUser) {
      alert(`Du kannst nur deine eigenen Einträge bearbeiten (${item.user_name}).`);
      return;
    }
    setEditingFeeding(item);
    try {
      setEditFeedingDateTime(format(parseISO(item.created_at), "yyyy-MM-dd'T'HH:mm"));
    } catch {
      setEditFeedingDateTime(format(new Date(), "yyyy-MM-dd'T'HH:mm"));
    }
  };

  const handleSaveFeedingTime = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingFeeding || !editFeedingDateTime || isSavingFeedingTime) return;

    try {
      setIsSavingFeedingTime(true);
      const newIso = new Date(editFeedingDateTime).toISOString();
      await updateFeedingTime(editingFeeding.id, newIso);
      setFeedings((prev) =>
        prev
          .map((f) => (f.id === editingFeeding.id ? { ...f, created_at: newIso } : f))
          .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime())
      );
      setEditingFeeding(null);
    } catch (err) {
      console.error(err);
      alert('Fehler beim Speichern der Uhrzeit.');
    } finally {
      setIsSavingFeedingTime(false);
    }
  };

  // Submit expense
  const handleAddExpenseSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentUser) return;
    const amountNum = parseFloat(expenseAmount.replace(',', '.'));
    if (isNaN(amountNum) || amountNum <= 0) {
      alert('Bitte gültigen Betrag eingeben');
      return;
    }

    try {
      setExpenseSubmitting(true);
      const newExp = await addExpense({
        paid_by: expensePayer,
        amount: amountNum,
        description: expenseDesc.trim() || 'Katzen-Bedarf',
      });

      setExpenses((prev) => [newExp, ...prev.filter((i) => i.id !== newExp.id)]);

      confetti({
        particleCount: 35,
        spread: 50,
        origin: { y: 0.8 },
      });

      setExpenseAmount('');
      setExpenseDesc('');
      setIsExpenseModalOpen(false);
    } finally {
      setExpenseSubmitting(false);
    }
  };

  // Submit / Delete Notice
  const handleSaveNotice = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentUser || !noticeInput.trim() || isNoticeSubmitting) return;

    try {
      setIsNoticeSubmitting(true);
      const saved = await postNotice(currentUser, noticeInput);
      setLatestNotice(saved);
      setIsNoticeModalOpen(false);
      setNoticeInput('');

      if (soundEnabled) {
        playMeowSound();
      }
      confetti({
        particleCount: 30,
        spread: 50,
        origin: { y: 0.7 },
      });
    } finally {
      setIsNoticeSubmitting(false);
    }
  };

  const handleDeleteNotice = async () => {
    if (!currentUser) return;
    if (confirm('Notiz für die WG löschen?')) {
      await deleteNotice(latestNotice?.id);
      setLatestNotice(null);
      setIsNoticeModalOpen(false);
      setNoticeInput('');
    }
  };

  // Only allowed to delete your own expense
  const handleDeleteExpense = async (exp: Expense) => {
    if (!currentUser) return;
    if (exp.paid_by !== currentUser) {
      alert(`Du kannst nur deine eigenen Ausgaben löschen (${exp.paid_by}).`);
      return;
    }
    if (confirm(`Einkauf ("${exp.description}") löschen?`)) {
      await removeExpense(exp.id);
      setExpenses((prev) => prev.filter((i) => i.id !== exp.id));
    }
  };

  // Confirm / Undo Settlement Payment
  const currentMonthKey = format(selectedMonthDate, 'yyyy-MM');

  const handleConfirmPayment = async (
    fromUser: string,
    toUser: string,
    amount: number,
    targetMonth: string = currentMonthKey
  ) => {
    if (!currentUser) return;
    if (currentUser !== toUser) {
      alert(`Nur ${toUser} (Empfänger) darf bestätigen, dass das Geld angekommen ist.`);
      return;
    }

    let monthDisplay = targetMonth;
    try {
      monthDisplay = format(parseISO(`${targetMonth}-01T00:00:00`), 'MMMM yyyy', { locale: de });
    } catch {
      monthDisplay = targetMonth;
    }

    if (confirm(`Bestätigen, dass du (${toUser}) ${amount.toFixed(2)} € von ${fromUser} für ${monthDisplay} erhalten hast?`)) {
      const conf = await confirmSettlementPayment({
        month: targetMonth,
        from_user: fromUser,
        to_user: toUser,
        amount,
      });
      setSettlements((prev) => [conf, ...prev.filter((s) => s.id !== conf.id)]);
      confetti({
        particleCount: 40,
        spread: 60,
        origin: { y: 0.7 },
      });
    }
  };

  const formatMonthBreakdown = (group: GroupedPastSettlement) => {
    if (group.items.length === 1) {
      return group.items[0].monthLabel;
    }
    return group.items
      .map((item) => {
        let shortMonth = item.monthLabel;
        try {
          shortMonth = format(parseISO(`${item.month}-01T00:00:00`), 'MMMM', { locale: de });
        } catch {
          shortMonth = item.monthLabel;
        }
        return `${shortMonth} (${item.amount.toFixed(2)} €)`;
      })
      .join(' + ');
  };

  const handleConfirmGroupedPayments = async (group: GroupedPastSettlement) => {
    if (!currentUser) return;
    if (group.items.length === 1) {
      const single = group.items[0];
      await handleConfirmPayment(single.from, single.to, single.amount, single.month);
      return;
    }

    const recipient = group.items[0]?.to;
    if (currentUser !== recipient) {
      alert(`Nur ${recipient} (Empfänger) darf bestätigen, dass das Geld angekommen ist.`);
      return;
    }

    const breakdown = formatMonthBreakdown(group);
    if (
      confirm(
        `Bestätigen, dass du (${recipient}) insgesamt ${group.totalAmount.toFixed(2)} € von ${group.person} erhalten hast?\n(${breakdown})`
      )
    ) {
      const createdConfs: SettlementConfirmation[] = [];
      for (const item of group.items) {
        const conf = await confirmSettlementPayment({
          month: item.month,
          from_user: item.from,
          to_user: item.to,
          amount: item.amount,
        });
        createdConfs.push(conf);
      }
      setSettlements((prev) => {
        const createdIds = new Set(createdConfs.map((c) => c.id));
        return [...createdConfs, ...prev.filter((s) => !createdIds.has(s.id))];
      });
      confetti({
        particleCount: 40,
        spread: 60,
        origin: { y: 0.7 },
      });
    }
  };

  const handleUndoPayment = async (confItem: SettlementConfirmation) => {
    if (!currentUser) return;
    if (currentUser !== confItem.to_user) {
      alert(`Nur ${confItem.to_user} (Empfänger) darf dies zurücknehmen.`);
      return;
    }

    if (confirm('Zahlungsbestätigung zurücknehmen?')) {
      await removeSettlementConfirmation(confItem.id);
      setSettlements((prev) => prev.filter((s) => s.id !== confItem.id));
    }
  };

  const handleJumpToMonth = (monthKey: string) => {
    try {
      const [y, m] = monthKey.split('-').map(Number);
      setSelectedMonthDate(new Date(y, m - 1, 1));
    } catch {
      // ignore
    }
  };

  // Add & delete direct credit / advance payment
  const handleOpenCreditModal = () => {
    if (!currentUser) return;
    const otherUsers = EXPENSE_USERS.filter((u) => u !== currentUser);
    if (otherUsers.length > 0 && !otherUsers.includes(creditFromUser)) {
      setCreditFromUser(otherUsers[0]);
    }
    setCreditAmount('');
    setCreditNote('');
    setIsCreditModalOpen(true);
  };

  const handleAddCreditSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentUser || creditSubmitting) return;
    if (!creditFromUser || creditFromUser === currentUser) {
      alert('Bitte eine andere Person auswählen.');
      return;
    }

    const amountNum = parseFloat(creditAmount.replace(',', '.'));
    if (isNaN(amountNum) || amountNum <= 0) {
      alert('Bitte gültigen Betrag eingeben');
      return;
    }

    try {
      setCreditSubmitting(true);
      const saved = await addDirectCredit({
        from_user: creditFromUser,
        to_user: currentUser,
        amount: amountNum,
        note: creditNote,
      });

      setSettlements((prev) => [saved, ...prev.filter((s) => s.id !== saved.id)]);
      setCreditAmount('');
      setCreditNote('');
      setIsCreditModalOpen(false);

      confetti({
        particleCount: 35,
        spread: 50,
        origin: { y: 0.7 },
      });
    } finally {
      setCreditSubmitting(false);
    }
  };

  const handleDeleteCredit = async (credit: DirectCredit) => {
    if (!currentUser) return;
    if (currentUser !== credit.to_user) {
      alert(`Nur ${credit.to_user} (Empfänger) darf dieses Guthaben löschen.`);
      return;
    }

    const msg =
      credit.usedAmount > 0.01
        ? `Guthaben von ${credit.from_user} (${credit.amount.toFixed(2)} €) löschen? Bereits verrechnete Monate (${credit.usedAmount.toFixed(2)} €) werden dann wieder als offen berechnet.`
        : `Guthaben von ${credit.from_user} (${credit.amount.toFixed(2)} €) löschen?`;

    if (confirm(msg)) {
      await removeSettlementConfirmation(credit.id);
      setSettlements((prev) => prev.filter((s) => s.id !== credit.id));
    }
  };

  // Unified ledger across ALL months (includes rolling credits/advances)
  const ledger = useMemo(() => {
    return calculateAllLedger(expenses, settlements);
  }, [expenses, settlements]);

  const allOpenSettlements = ledger.openSettlements;
  const directCredits = ledger.credits;

  // ONLY past months open settlements (user requested: "es muss nur zeigen von letzten Monate")
  const pastMonthsOpen = useMemo(() => {
    return allOpenSettlements.filter((s) => s.isPastMonth);
  }, [allOpenSettlements]);

  // What currentUser personally owes from past months (raw + summed per person)
  const myPastDebts = useMemo(() => {
    if (!currentUser) return [];
    return pastMonthsOpen.filter((s) => s.from === currentUser);
  }, [pastMonthsOpen, currentUser]);

  const myGroupedPastDebts = useMemo(() => {
    return groupOpenSettlementsByPerson(myPastDebts, 'to');
  }, [myPastDebts]);

  const myTotalPastDebt = useMemo(() => {
    return Number(myPastDebts.reduce((sum, s) => sum + s.amount, 0).toFixed(2));
  }, [myPastDebts]);

  // What currentUser personally is owed from past months (raw + summed per person)
  const myPastCredits = useMemo(() => {
    if (!currentUser) return [];
    return pastMonthsOpen.filter((s) => s.to === currentUser);
  }, [pastMonthsOpen, currentUser]);

  const myGroupedPastCredits = useMemo(() => {
    return groupOpenSettlementsByPerson(myPastCredits, 'from');
  }, [myPastCredits]);

  const myTotalPastCredit = useMemo(() => {
    return Number(myPastCredits.reduce((sum, s) => sum + s.amount, 0).toFixed(2));
  }, [myPastCredits]);

  // Filter expenses by selected month
  const selectedMonthExpenses = expenses.filter((e) => {
    try {
      const expDate = parseISO(e.created_at);
      return (
        expDate.getMonth() === selectedMonthDate.getMonth() &&
        expDate.getFullYear() === selectedMonthDate.getFullYear()
      );
    } catch {
      return false;
    }
  });

  const settlementData = ledger.monthsMap.get(currentMonthKey) || getEmptyMonthlySettlement();

  const getTypeLabel = (type: FeedingType) => {
    if (type === 'nass') return 'Nassfutter';
    if (type === 'trocken') return 'Trockenfutter';
    if (type === 'leckerli') return 'Leckerlies';
    if (type === 'klo') return 'Toilette';
    if (type === 'medizin') return 'Medizin (Luna)';
    return type;
  };

  const getTypeIcon = (type: FeedingType) => {
    if (type === 'nass') return '🥣';
    if (type === 'trocken') return '🍪';
    if (type === 'leckerli') return '🐟';
    if (type === 'klo') return '🧹';
    if (type === 'medizin') return '💊';
    return '🐾';
  };

  let noticeTimeStr = '';
  if (latestNotice) {
    try {
      const d = parseISO(latestNotice.created_at);
      if (isToday(d)) {
        noticeTimeStr = `Heute, ${format(d, 'HH:mm', { locale: de })} Uhr`;
      } else if (isYesterday(d)) {
        noticeTimeStr = `Gestern, ${format(d, 'HH:mm', { locale: de })} Uhr`;
      } else {
        noticeTimeStr = `${format(d, 'd. MMM, HH:mm', { locale: de })} Uhr`;
      }
    } catch {
      noticeTimeStr = '';
    }
  }

  // ================= 1. PIN LOGIN SCREEN =================
  if (isAuthLoading) {
    return null;
  }

  if (!currentUser) {
    return (
      <div className="min-h-screen bg-slate-900 text-white flex flex-col items-center justify-center p-4">
        <div className="w-full max-w-xs space-y-6 text-center">
          {/* Top Cat Icon */}
          <div className="space-y-2">
            <div className="w-16 h-16 mx-auto rounded-3xl bg-gradient-to-tr from-orange-500 to-amber-500 flex items-center justify-center text-3xl shadow-lg shadow-orange-500/30">
              🐱
            </div>
            <h1 className="text-xl font-black tracking-tight">{CAT_NAMES}</h1>
            <p className="text-xs text-slate-400 font-medium">
              PIN eingeben
            </p>
          </div>

          {/* PIN Display Bubbles */}
          <div className="flex justify-center items-center gap-4 py-2">
            <div
              className={`w-6 h-6 rounded-full border-2 transition-all ${
                pinInput.length >= 1
                  ? 'bg-orange-500 border-orange-500 scale-110'
                  : 'border-slate-600 bg-slate-800'
              } ${pinError ? 'bg-rose-500 border-rose-500 animate-bounce' : ''}`}
            />
            <div
              className={`w-6 h-6 rounded-full border-2 transition-all ${
                pinInput.length >= 2
                  ? 'bg-orange-500 border-orange-500 scale-110'
                  : 'border-slate-600 bg-slate-800'
              } ${pinError ? 'bg-rose-500 border-rose-500 animate-bounce' : ''}`}
            />
          </div>

          {pinError && (
            <p className="text-xs text-rose-400 font-bold animate-fadeIn">
              Falscher PIN
            </p>
          )}

          {/* Keypad */}
          <div className="grid grid-cols-3 gap-3 pt-2">
            {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((num) => (
              <button
                key={num}
                onClick={() => handlePinDigit(num)}
                className="h-14 rounded-2xl bg-slate-800 hover:bg-slate-700 active:bg-orange-500 active:scale-95 text-xl font-bold text-slate-100 transition-all shadow-sm flex items-center justify-center"
              >
                {num}
              </button>
            ))}
            <div />
            <button
              onClick={() => handlePinDigit('0')}
              className="h-14 rounded-2xl bg-slate-800 hover:bg-slate-700 active:bg-orange-500 active:scale-95 text-xl font-bold text-slate-100 transition-all shadow-sm flex items-center justify-center"
            >
              0
            </button>
            <button
              onClick={handlePinDelete}
              className="h-14 rounded-2xl bg-slate-800/60 hover:bg-slate-700 active:scale-95 text-slate-400 hover:text-slate-100 transition-all flex items-center justify-center"
              title="Löschen"
            >
              <Delete className="w-5 h-5" />
            </button>
          </div>
        </div>
      </div>
    );
  }

  // ================= 2. MAIN APP SCREEN =================
  return (
    <div className="min-h-screen bg-slate-100 dark:bg-slate-950 text-slate-900 dark:text-slate-100 flex flex-col pb-10">
      {/* Top Header */}
      <header className="bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 px-4 py-3 sticky top-0 z-20 shadow-sm">
        <div className="max-w-md mx-auto flex items-center justify-between">
          <div>
            <h1 className="text-base font-black tracking-tight text-slate-900 dark:text-white flex items-center gap-1.5 leading-tight">
              <span>🐱</span> {CAT_NAMES}
            </h1>
          </div>

          <div className="flex items-center gap-1.5">
            {/* Logged in User Badge & Logout */}
            <button
              onClick={handleLogout}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-100 text-xs font-bold transition-all shadow-2xs"
              title="Abmelden"
            >
              <User className="w-3.5 h-3.5 text-orange-500" />
              <span>{currentUser}</span>
              <LogOut className="w-3 h-3 text-slate-400 ml-0.5" />
            </button>

            {/* Sound Toggle */}
            <button
              onClick={toggleSound}
              className={`p-2 rounded-full border transition-all active:scale-95 ${
                soundEnabled
                  ? 'bg-orange-50 border-orange-200 text-orange-600 dark:bg-orange-950/60 dark:border-orange-800 dark:text-orange-400'
                  : 'bg-slate-100 border-slate-200 text-slate-400 dark:bg-slate-800 dark:border-slate-700'
              }`}
              title={soundEnabled ? 'Ton an' : 'Ton aus'}
            >
              {soundEnabled ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4" />}
            </button>
          </div>
        </div>

        {/* Tab Navigation */}
        <div className="max-w-md mx-auto mt-2.5 grid grid-cols-2 gap-1.5 p-1 bg-slate-100 dark:bg-slate-800/80 rounded-2xl">
          <button
            onClick={() => setActiveTab('feeding')}
            className={`py-2 px-3 rounded-xl font-bold text-xs flex items-center justify-center gap-1.5 transition-all ${
              activeTab === 'feeding'
                ? 'bg-white dark:bg-slate-900 text-orange-600 dark:text-orange-400 shadow-sm'
                : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
            }`}
          >
            <span>🥣</span> Futter & Klo
          </button>
          <button
            onClick={() => setActiveTab('expenses')}
            className={`py-2 px-3 rounded-xl font-bold text-xs flex items-center justify-center gap-1.5 transition-all ${
              activeTab === 'expenses'
                ? 'bg-white dark:bg-slate-900 text-emerald-600 dark:text-emerald-400 shadow-sm'
                : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
            }`}
          >
            <span>💰</span>
            <span>Kasse</span>
            {myGroupedPastDebts.length > 0 ? (
              <span className="ml-0.5 px-1.5 py-0.2 rounded-full text-[10px] font-black bg-rose-500 text-white shadow-xs animate-pulse">
                {myGroupedPastDebts.length}
              </span>
            ) : myGroupedPastCredits.length > 0 ? (
              <span className="ml-0.5 px-1.5 py-0.2 rounded-full text-[10px] font-black bg-emerald-500 text-white shadow-xs">
                {myGroupedPastCredits.length}
              </span>
            ) : null}
          </button>
        </div>
      </header>

      {/* Main Content Area */}
      <main className="max-w-md w-full mx-auto px-4 py-3 space-y-3 flex-1">
        {/* ================= TAB 1: FÜTTERUNG & TOILETTE ================= */}
        {activeTab === 'feeding' && (
          <div className="space-y-3 animate-fadeIn">
            {/* WG NOTIZ / PINNWAND BANNER */}
            {latestNotice ? (
              <div className="bg-gradient-to-r from-amber-50 to-orange-50 dark:from-amber-950/40 dark:to-orange-950/30 border border-amber-300/80 dark:border-amber-800/80 rounded-2xl p-3.5 shadow-xs space-y-1.5 transition-all">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-1.5 text-xs font-bold text-amber-900 dark:text-amber-200">
                    <span className="text-sm">📌</span>
                    <span>Notiz von</span>
                    <span className="text-orange-600 dark:text-orange-400 font-black">
                      {latestNotice.user_name}
                    </span>
                    {noticeTimeStr && (
                      <span className="text-[10px] text-slate-400 font-normal">
                        • {noticeTimeStr}
                      </span>
                    )}
                  </div>

                  <div className="flex items-center gap-1">
                    <button
                      onClick={() => {
                        setNoticeInput(latestNotice.message);
                        setIsNoticeModalOpen(true);
                      }}
                      className="px-2 py-1 rounded-lg hover:bg-amber-100/80 dark:hover:bg-amber-900/60 text-amber-800 dark:text-amber-200 text-xs font-bold flex items-center gap-1 transition-all active:scale-95"
                      title="Notiz ändern / neu schreiben"
                    >
                      <Edit3 className="w-3 h-3" />
                      <span className="text-[11px]">Ändern</span>
                    </button>
                    <button
                      onClick={handleDeleteNotice}
                      className="p-1 rounded-lg hover:bg-rose-100/80 dark:hover:bg-rose-950/60 text-slate-400 hover:text-rose-600 transition-all active:scale-95"
                      title="Notiz löschen"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                <p className="text-xs font-semibold text-slate-800 dark:text-slate-100 leading-relaxed whitespace-pre-wrap break-words">
                  {latestNotice.message}
                </p>
              </div>
            ) : (
              <div
                onClick={() => {
                  setNoticeInput('');
                  setIsNoticeModalOpen(true);
                }}
                className="bg-white/70 dark:bg-slate-900/70 border border-dashed border-slate-300 dark:border-slate-800 hover:border-orange-400 rounded-2xl p-2.5 px-3.5 flex items-center justify-between cursor-pointer active:scale-[0.99] transition-all group shadow-2xs"
              >
                <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                  <span className="text-sm group-hover:scale-110 transition-transform">💬</span>
                  <span className="font-medium">Keine WG-Nachricht hinterlegt</span>
                </div>
                <span className="text-[11px] font-bold text-orange-600 dark:text-orange-400 flex items-center gap-1">
                  <Plus className="w-3 h-3" />
                  <span>Notiz schreiben</span>
                </span>
              </div>
            )}

            {/* 1. NASSFUTTER */}
            <div
              onClick={() => handleInstantFeed('nass')}
              className="bg-white dark:bg-slate-900 rounded-2xl p-4 border border-slate-200 dark:border-slate-800 shadow-sm active:scale-[0.98] transition-all cursor-pointer flex items-center justify-between"
            >
              <div className="flex items-center gap-3.5">
                <div className="w-12 h-12 text-2xl bg-orange-100 dark:bg-orange-950/60 rounded-2xl flex items-center justify-center">
                  🥣
                </div>
                <div>
                  <div className="flex items-center gap-2">
                    <h2 className="text-base font-bold text-slate-900 dark:text-white">
                      Nassfutter
                    </h2>
                    <span
                      className={`text-xs px-2 py-0.5 rounded-full font-bold ${
                        nassStats.count > 0
                          ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300'
                          : 'bg-rose-100 text-rose-800 dark:bg-rose-950 dark:text-rose-300'
                      }`}
                    >
                      {nassStats.count > 0 ? `${nassStats.count}x heute` : 'Noch keins'}
                    </span>
                  </div>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    {nassStats.last
                      ? `Zuletzt ${nassStats.timeStr} Uhr von ${nassStats.last.user_name}`
                      : 'Heute noch nicht'}
                  </p>
                </div>
              </div>
              <button className="w-9 h-9 rounded-full bg-orange-500 text-white flex items-center justify-center font-bold shadow-sm">
                <Plus className="w-4 h-4" />
              </button>
            </div>

            {/* 2. TROCKENFUTTER */}
            <div
              onClick={() => handleInstantFeed('trocken')}
              className="bg-white dark:bg-slate-900 rounded-2xl p-4 border border-slate-200 dark:border-slate-800 shadow-sm active:scale-[0.98] transition-all cursor-pointer flex items-center justify-between"
            >
              <div className="flex items-center gap-3.5">
                <div className="w-12 h-12 text-2xl bg-amber-100 dark:bg-amber-950/60 rounded-2xl flex items-center justify-center">
                  🍪
                </div>
                <div>
                  <div className="flex items-center gap-2">
                    <h2 className="text-base font-bold text-slate-900 dark:text-white">
                      Trockenfutter
                    </h2>
                    <span
                      className={`text-xs px-2 py-0.5 rounded-full font-bold ${
                        trockenStats.count > 0
                          ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300'
                          : 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300'
                      }`}
                    >
                      {trockenStats.count > 0 ? `${trockenStats.count}x heute` : '0x heute'}
                    </span>
                  </div>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    {trockenStats.last
                      ? `Zuletzt ${trockenStats.timeStr} Uhr von ${trockenStats.last.user_name}`
                      : 'Heute noch nicht'}
                  </p>
                </div>
              </div>
              <button className="w-9 h-9 rounded-full bg-amber-500 text-white flex items-center justify-center font-bold shadow-sm">
                <Plus className="w-4 h-4" />
              </button>
            </div>

            {/* 3. LECKERLIES */}
            <div
              onClick={() => handleInstantFeed('leckerli')}
              className="bg-white dark:bg-slate-900 rounded-2xl p-4 border border-slate-200 dark:border-slate-800 shadow-sm active:scale-[0.98] transition-all cursor-pointer flex items-center justify-between"
            >
              <div className="flex items-center gap-3.5">
                <div className="w-12 h-12 text-2xl bg-pink-100 dark:bg-pink-950/60 rounded-2xl flex items-center justify-center">
                  🐟
                </div>
                <div>
                  <div className="flex items-center gap-2">
                    <h2 className="text-base font-bold text-slate-900 dark:text-white">
                      Leckerlies
                    </h2>
                    <span
                      className={`text-xs px-2 py-0.5 rounded-full font-bold ${
                        leckerliStats.count > 0
                          ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300'
                          : 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300'
                      }`}
                    >
                      {leckerliStats.count > 0 ? `${leckerliStats.count}x heute` : '0x heute'}
                    </span>
                  </div>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    {leckerliStats.last
                      ? `Zuletzt ${leckerliStats.timeStr} Uhr von ${leckerliStats.last.user_name}`
                      : 'Heute noch keine'}
                  </p>
                </div>
              </div>
              <button className="w-9 h-9 rounded-full bg-pink-500 text-white flex items-center justify-center font-bold shadow-sm">
                <Plus className="w-4 h-4" />
              </button>
            </div>

            {/* 4. TOILETTE PUTZEN */}
            <div
              onClick={() => handleInstantFeed('klo')}
              className="bg-white dark:bg-slate-900 rounded-2xl p-4 border border-slate-200 dark:border-slate-800 shadow-sm active:scale-[0.98] transition-all cursor-pointer flex items-center justify-between"
            >
              <div className="flex items-center gap-3.5">
                <div className="w-12 h-12 text-2xl bg-teal-100 dark:bg-teal-950/60 rounded-2xl flex items-center justify-center">
                  🧹
                </div>
                <div>
                  <div className="flex items-center gap-2">
                    <h2 className="text-base font-bold text-slate-900 dark:text-white">
                      Toilette
                    </h2>
                    <span
                      className={`text-xs px-2 py-0.5 rounded-full font-bold ${
                        kloStats.count > 0
                          ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300'
                          : 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300'
                      }`}
                    >
                      {kloStats.count > 0 ? `${kloStats.count}x sauber` : 'Noch nicht'}
                    </span>
                  </div>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    {kloStats.last
                      ? `Zuletzt ${kloStats.timeStr} Uhr von ${kloStats.last.user_name}`
                      : 'Heute noch nicht'}
                  </p>
                </div>
              </div>
              <button className="w-9 h-9 rounded-full bg-teal-500 text-white flex items-center justify-center font-bold shadow-sm">
                <Plus className="w-4 h-4" />
              </button>
            </div>

            {/* 5. MEDIZIN (LUNA) */}
            <div
              onClick={() => handleInstantFeed('medizin')}
              className="bg-white dark:bg-slate-900 rounded-2xl p-4 border border-slate-200 dark:border-slate-800 shadow-sm active:scale-[0.98] transition-all cursor-pointer flex items-center justify-between"
            >
              <div className="flex items-center gap-3.5">
                <div className="w-12 h-12 text-2xl bg-rose-100 dark:bg-rose-950/60 rounded-2xl flex items-center justify-center">
                  💊
                </div>
                <div>
                  <div className="flex items-center gap-2">
                    <h2 className="text-base font-bold text-slate-900 dark:text-white">
                      Medizin
                    </h2>
                    <span className="text-[10px] font-semibold text-rose-500 bg-rose-50 dark:bg-rose-950/40 px-1.5 py-0.5 rounded-md">
                      Luna
                    </span>
                    <span
                      className={`text-xs px-2 py-0.5 rounded-full font-bold ${
                        medizinStats.count > 0
                          ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300'
                          : 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300'
                      }`}
                    >
                      {medizinStats.count > 0 ? `${medizinStats.count}x gegeben` : 'Noch nicht'}
                    </span>
                  </div>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    {medizinStats.last
                      ? `Zuletzt ${medizinStats.timeStr} Uhr von ${medizinStats.last.user_name}`
                      : 'Heute noch nicht'}
                  </p>
                </div>
              </div>
              <button className="w-9 h-9 rounded-full bg-rose-500 text-white flex items-center justify-center font-bold shadow-sm">
                <Plus className="w-4 h-4" />
              </button>
            </div>

            {/* 3-DAY TIMELINE */}
            <div className="pt-2">
              <div className="flex items-center justify-between mb-2 px-1">
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-400">
                  Verlauf (3 Tage)
                </h3>
                <span className="text-xs text-slate-400 font-medium">
                  {feedings.length} {feedings.length === 1 ? 'Eintrag' : 'Einträge'}
                </span>
              </div>

              {feedings.length === 0 ? (
                <div className="bg-white dark:bg-slate-900 rounded-2xl p-5 text-center border border-slate-200 dark:border-slate-800 text-slate-400 text-xs">
                  In den letzten 3 Tagen noch nichts eingetragen.
                </div>
              ) : (
                <div className="space-y-2">
                  {feedings.map((item) => {
                    let time = '';
                    try {
                      const itemDate = parseISO(item.created_at);
                      if (isToday(itemDate)) {
                        time = `Heute, ${format(itemDate, 'HH:mm', { locale: de })} Uhr`;
                      } else if (isYesterday(itemDate)) {
                        time = `Gestern, ${format(itemDate, 'HH:mm', { locale: de })} Uhr`;
                      } else {
                        time = `${format(itemDate, 'EEE, d. MMM · HH:mm', { locale: de })} Uhr`;
                      }
                    } catch {
                      time = '';
                    }
                    const isMyEntry = item.user_name === currentUser;

                    return (
                      <div
                        key={item.id}
                        className="bg-white dark:bg-slate-900 rounded-xl px-3.5 py-2.5 border border-slate-200 dark:border-slate-800 flex items-center justify-between shadow-xs"
                      >
                        <div className="flex items-center gap-2.5">
                          <span className="text-lg">{getTypeIcon(item.type)}</span>
                          <div>
                            <div className="text-xs font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                              <span>{getTypeLabel(item.type)}</span>
                              <span className="text-orange-600 dark:text-orange-400 font-semibold">
                                {item.user_name}
                              </span>
                            </div>
                            <span className="text-[11px] text-slate-400">{time}</span>
                          </div>
                        </div>

                        {/* Actions ONLY for creator */}
                        {isMyEntry ? (
                          <div className="flex items-center gap-0.5">
                            <button
                              onClick={() => handleOpenEditTime(item)}
                              className="p-2 text-slate-400 hover:text-orange-500 active:scale-90 transition-all"
                              title="Uhrzeit ändern"
                            >
                              <Clock className="w-4 h-4" />
                            </button>
                            <button
                              onClick={() => handleDeleteFeeding(item)}
                              className="p-2 text-slate-300 hover:text-rose-500 active:scale-90 transition-all"
                              title="Löschen"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                        ) : (
                          <div className="p-2 opacity-20">
                            <Lock className="w-3.5 h-3.5 text-slate-400" />
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        )}

        {/* ================= TAB 2: KATZEN-KASSE & AUSGABEN ================= */}
        {activeTab === 'expenses' && (
          <div className="space-y-4 animate-fadeIn">
            {/* NOTIFICATION: NUR OFFENE ZAHLUNGEN AUS VORMONATEN FÜR MICH (SUMMIERT PRO PERSON) */}
            {(myGroupedPastDebts.length > 0 || myGroupedPastCredits.length > 0) && (
              <div className="bg-gradient-to-br from-amber-50 to-orange-50 dark:from-amber-950/40 dark:to-orange-950/30 rounded-3xl p-4 border border-amber-300 dark:border-amber-800/70 shadow-sm space-y-3 animate-fadeIn">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2.5">
                    <div className="w-8 h-8 rounded-xl bg-amber-500 text-white flex items-center justify-center shadow-xs">
                      <Bell className="w-4 h-4" />
                    </div>
                    <div>
                      <h3 className="text-xs font-black uppercase tracking-wider text-amber-900 dark:text-amber-200">
                        Zahlungserinnerung (Vormonate)
                      </h3>
                      <p className="text-[11px] text-amber-800 dark:text-amber-300 font-medium">
                        {myGroupedPastDebts.length > 0
                          ? `Du hast noch ${myGroupedPastDebts.length} offene ${myGroupedPastDebts.length === 1 ? 'Zahlung' : 'Zahlungen'}`
                          : `Du erhältst noch Geld von ${myGroupedPastCredits.length} ${myGroupedPastCredits.length === 1 ? 'Person' : 'Personen'}`}
                      </p>
                    </div>
                  </div>
                  <span className="text-xs font-bold px-2 py-0.5 rounded-full bg-amber-200/90 dark:bg-amber-900 text-amber-950 dark:text-amber-100">
                    {myGroupedPastDebts.length + myGroupedPastCredits.length} offen
                  </span>
                </div>

                {/* WAS ICH NOCH AUS VORMONATEN ZAHLEN MUSS */}
                {myGroupedPastDebts.length > 0 && (
                  <div className="bg-white/90 dark:bg-slate-900/90 border border-rose-300 dark:border-rose-900/70 rounded-2xl p-3 space-y-2 shadow-xs">
                    <div className="flex items-center justify-between text-xs font-extrabold text-rose-700 dark:text-rose-300">
                      <span className="flex items-center gap-1.5">
                        <AlertTriangle className="w-3.5 h-3.5 text-rose-600 shrink-0" />
                        Du musst noch zahlen:
                      </span>
                      <span className="text-sm font-black text-rose-600 dark:text-rose-400">
                        {myTotalPastDebt.toFixed(2)} €
                      </span>
                    </div>

                    <div className="space-y-1.5">
                      {myGroupedPastDebts.map((group) => (
                        <div
                          key={`debt_${group.person}`}
                          className="flex items-center justify-between p-2 rounded-xl bg-rose-50/60 dark:bg-rose-950/30 text-xs gap-2"
                        >
                          <div>
                            <span className="font-bold text-slate-800 dark:text-slate-100">
                              {group.totalAmount.toFixed(2)} € an{' '}
                              <span className="text-rose-600 dark:text-rose-400 font-black">
                                {group.person}
                              </span>
                            </span>
                            <span className="text-[10px] text-slate-500 dark:text-slate-400 block">
                              {formatMonthBreakdown(group)}
                            </span>
                          </div>

                          <button
                            onClick={() => handleJumpToMonth(group.items[0].month)}
                            className="px-2.5 py-1 rounded-lg bg-rose-100 dark:bg-rose-900/60 hover:bg-rose-200 text-rose-800 dark:text-rose-200 font-bold text-[11px] flex items-center gap-1 shrink-0 active:scale-95 transition-all"
                          >
                            <span>Zum Monat</span>
                            <ChevronRight className="w-3 h-3" />
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* WAS ICH NOCH AUS VORMONATEN BEKOMME */}
                {myGroupedPastCredits.length > 0 && (
                  <div className="bg-white/90 dark:bg-slate-900/90 border border-emerald-300 dark:border-emerald-900/70 rounded-2xl p-3 space-y-2 shadow-xs">
                    <div className="flex items-center justify-between text-xs font-extrabold text-emerald-700 dark:text-emerald-300">
                      <span className="flex items-center gap-1.5">
                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                        Du bekommst noch Geld:
                      </span>
                      <span className="text-sm font-black text-emerald-600 dark:text-emerald-400">
                        {myTotalPastCredit.toFixed(2)} €
                      </span>
                    </div>

                    <div className="space-y-1.5">
                      {myGroupedPastCredits.map((group) => (
                        <div
                          key={`credit_${group.person}`}
                          className="flex items-center justify-between p-2 rounded-xl bg-emerald-50/60 dark:bg-emerald-950/30 text-xs gap-2"
                        >
                          <div>
                            <span className="font-bold text-slate-800 dark:text-slate-100">
                              {group.totalAmount.toFixed(2)} € von{' '}
                              <span className="text-emerald-600 dark:text-emerald-400 font-black">
                                {group.person}
                              </span>
                            </span>
                            <span className="text-[10px] text-slate-500 dark:text-slate-400 block">
                              {formatMonthBreakdown(group)}
                            </span>
                          </div>

                          <div className="flex items-center gap-1.5 shrink-0">
                            <button
                              onClick={() => handleConfirmGroupedPayments(group)}
                              className="px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-[11px] flex items-center gap-1 shadow-xs active:scale-95 transition-all"
                              title="Als erhalten bestätigen"
                            >
                              <Check className="w-3 h-3" />
                              <span>Erhalten</span>
                            </button>
                            <button
                              onClick={() => handleJumpToMonth(group.items[0].month)}
                              className="p-1 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                              title="Zu diesem Monat springen"
                            >
                              <ChevronRight className="w-4 h-4" />
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* MONTH SWITCHER HEADER */}
            <div className="flex items-center justify-between bg-white dark:bg-slate-900 p-2.5 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-xs">
              <button
                onClick={() => setSelectedMonthDate((prev) => subMonths(prev, 1))}
                className="p-2 rounded-xl text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 active:scale-95 transition-all"
              >
                <ChevronLeft className="w-5 h-5" />
              </button>

              <div className="text-center">
                <span className="text-sm font-black text-slate-900 dark:text-white block">
                  {format(selectedMonthDate, 'MMMM yyyy', { locale: de })}
                </span>
              </div>

              <button
                onClick={() => setSelectedMonthDate((prev) => addMonths(prev, 1))}
                className="p-2 rounded-xl text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 active:scale-95 transition-all"
              >
                <ChevronRight className="w-5 h-5" />
              </button>
            </div>

            {/* MONTH TOTAL BANNER */}
            <div className="bg-gradient-to-br from-emerald-600 to-teal-700 text-white rounded-3xl p-5 shadow-md">
              <div className="flex items-baseline justify-between">
                <div>
                  <p className="text-3xl font-black">{settlementData.total.toFixed(2)} €</p>
                  <p className="text-xs text-emerald-100 font-medium mt-0.5">
                    Gesamt ({format(selectedMonthDate, 'MMMM', { locale: de })})
                  </p>
                </div>
                <div className="text-right">
                  <p className="text-lg font-bold">{settlementData.perPerson.toFixed(2)} €</p>
                  <p className="text-[11px] text-emerald-100">pro Person ({EXPENSE_USERS.length})</p>
                </div>
              </div>

              {/* Add Expense & Direct Credit Buttons */}
              {EXPENSE_USERS.includes(currentUser) && (
                <div className="mt-4 grid grid-cols-2 gap-2">
                  <button
                    onClick={() => {
                      setExpensePayer(currentUser);
                      setIsExpenseModalOpen(true);
                    }}
                    className="py-3 px-3 bg-white text-emerald-800 rounded-2xl font-bold text-xs flex items-center justify-center gap-1.5 shadow-sm active:scale-[0.98] transition-all hover:bg-emerald-50"
                  >
                    <Plus className="w-4 h-4" />
                    <span>Ausgabe</span>
                  </button>
                  <button
                    onClick={handleOpenCreditModal}
                    className="py-3 px-3 bg-white/15 hover:bg-white/25 text-white border border-white/25 rounded-2xl font-bold text-xs flex items-center justify-center gap-1.5 active:scale-[0.98] transition-all"
                  >
                    <Wallet className="w-4 h-4" />
                    <span>Geld erhalten</span>
                  </button>
                </div>
              )}
            </div>

            {/* GUTHABEN & VORAUSZAHLUNGEN */}
            {directCredits.length > 0 && (
              <div className="bg-white dark:bg-slate-900 rounded-3xl p-4 border border-sky-200 dark:border-sky-900/70 shadow-sm space-y-2.5">
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-sky-700 dark:text-sky-400 flex items-center gap-1.5">
                    <Wallet className="w-3.5 h-3.5" />
                    <span>Guthaben & Vorschüsse</span>
                  </h3>
                  <span className="text-[11px] text-slate-400 font-medium">
                    wird automatisch verrechnet
                  </span>
                </div>

                <div className="space-y-2">
                  {directCredits.map((c) => {
                    const isUsedUp = c.remainingAmount <= 0.01;
                    const canDelete = currentUser === c.to_user;
                    const isMyCreditGiven = currentUser === c.from_user;
                    const isMyCreditHeld = currentUser === c.to_user;

                    return (
                      <div
                        key={c.id}
                        className={`p-3 rounded-2xl border flex items-center justify-between gap-2 text-xs ${
                          isUsedUp
                            ? 'bg-slate-50 dark:bg-slate-800/40 border-slate-200/70 dark:border-slate-800 opacity-65'
                            : 'bg-sky-50/70 dark:bg-sky-950/30 border-sky-200 dark:border-sky-800/70'
                        }`}
                      >
                        <div className="space-y-0.5">
                          <div className="flex items-center gap-1.5 font-bold flex-wrap">
                            <span className={isMyCreditGiven ? 'text-sky-700 dark:text-sky-300 font-black underline' : 'text-slate-800 dark:text-slate-200'}>
                              {c.from_user} {isMyCreditGiven ? '(Du)' : ''}
                            </span>
                            <ArrowRight className="w-3 h-3 text-slate-400" />
                            <span className={isMyCreditHeld ? 'text-emerald-700 dark:text-emerald-300 font-black underline' : 'text-slate-800 dark:text-slate-200'}>
                              {c.to_user} {isMyCreditHeld ? '(Du)' : ''}
                            </span>
                            {c.note && (
                              <span className="text-[10px] px-1.5 py-0.5 rounded-md bg-white/80 dark:bg-slate-800 text-slate-600 dark:text-slate-300 font-semibold border border-slate-200/70 dark:border-slate-700">
                                {c.note}
                              </span>
                            )}
                          </div>

                          {isUsedUp ? (
                            <p className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                              ✓ Aufgebraucht ({c.amount.toFixed(2)} € komplett verrechnet)
                            </p>
                          ) : (
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span className="text-sm font-black text-sky-700 dark:text-sky-300">
                                {c.remainingAmount.toFixed(2)} € übrig
                              </span>
                              <span className="text-[10px] text-slate-500 dark:text-slate-400">
                                {c.usedAmount > 0.01
                                  ? `(von ${c.amount.toFixed(2)} € · ${c.usedAmount.toFixed(2)} € verrechnet)`
                                  : `(von ${c.amount.toFixed(2)} €)`}
                              </span>
                            </div>
                          )}
                        </div>

                        {canDelete ? (
                          <button
                            onClick={() => handleDeleteCredit(c)}
                            className="p-2 text-slate-400 hover:text-rose-500 active:scale-90 transition-all shrink-0"
                            title="Guthaben löschen"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        ) : (
                          <div className="p-2 opacity-25 shrink-0">
                            <Lock className="w-3.5 h-3.5 text-slate-400" />
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* WHO OWES WHOM */}
            <div className="bg-white dark:bg-slate-900 rounded-3xl p-5 border border-slate-200 dark:border-slate-800 shadow-sm space-y-3">
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                Wer schuldet wem?
              </h3>

              {/* 1. Offene Schulden */}
              {settlementData.openSettlements.length === 0 ? (
                <div className="p-4 rounded-2xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 flex items-center gap-3">
                  <CheckCircle2 className="w-5 h-5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                  <p className="text-xs font-medium text-emerald-900 dark:text-emerald-200">
                    {settlementData.total === 0
                      ? 'Keine Ausgaben vorhanden.'
                      : 'Alles bezahlt & ausgeglichen! 🎉'}
                  </p>
                </div>
              ) : (
                <div className="space-y-2">
                  {settlementData.openSettlements.map((s) => {
                    const isMyDebt = currentUser === s.from;
                    const isMyCredit = currentUser === s.to;
                    const canSettle = isMyCredit; // Only the person receiving the money can confirm it arrived!

                    return (
                      <div
                        key={s.id}
                        className={`p-3.5 rounded-2xl border flex items-center justify-between gap-2 shadow-xs transition-all ${
                          canSettle
                            ? 'bg-amber-50/70 dark:bg-amber-950/30 border-amber-300 dark:border-amber-800'
                            : 'bg-slate-50 dark:bg-slate-800/60 border-slate-200/80 dark:border-slate-700/80 opacity-70'
                        }`}
                      >
                        <div>
                          <div className="flex items-center gap-2 text-xs font-bold">
                            <span className={isMyDebt ? 'text-rose-600 font-black underline' : 'text-rose-600 dark:text-rose-400'}>
                              {s.from} {isMyDebt ? '(Du)' : ''}
                            </span>
                            <ArrowRight className="w-3.5 h-3.5 text-slate-400" />
                            <span className={isMyCredit ? 'text-emerald-600 font-black underline' : 'text-emerald-600 dark:text-emerald-400'}>
                              {s.to} {isMyCredit ? '(Du)' : ''}
                            </span>
                          </div>
                          <span className="text-sm font-black text-slate-900 dark:text-white">
                            {s.amount.toFixed(2)} €
                          </span>
                          {s.creditUsed !== undefined && s.creditUsed > 0.01 && s.originalAmount !== undefined && (
                            <span className="text-[10px] text-sky-700 dark:text-sky-400 font-semibold block">
                              {s.originalAmount.toFixed(2)} € − {s.creditUsed.toFixed(2)} € Guthaben
                            </span>
                          )}
                        </div>

                        {/* Pay Button ONLY for recipient */}
                        {canSettle ? (
                          <button
                            onClick={() => handleConfirmPayment(s.from, s.to, s.amount)}
                            className="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs flex items-center gap-1.5 shadow-sm active:scale-95 transition-all"
                            title="Als erhalten bestätigen"
                          >
                            <Check className="w-3.5 h-3.5" />
                            <span>Erhalten</span>
                          </button>
                        ) : (
                          <div className="flex items-center gap-1 text-[10px] text-slate-400 font-medium">
                            <Lock className="w-3 h-3" />
                            <span>Nur {s.to}</span>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}

              {/* 2. Bereits beglichene Zahlungen */}
              {settlementData.paidSettlements.length > 0 && (
                <div className="pt-2 border-t border-slate-100 dark:border-slate-800 space-y-2">
                  <p className="text-[11px] text-slate-400 font-bold">
                    Beglichen ({settlementData.paidSettlements.length}):
                  </p>
                  <div className="space-y-1.5">
                    {settlementData.paidSettlements.map((s) => {
                      const canUndo = !s.isCoveredByCredit && currentUser === s.to;

                      return (
                        <div
                          key={s.id}
                          className={`px-3 py-2 rounded-xl border flex items-center justify-between text-xs ${
                            s.isCoveredByCredit
                              ? 'bg-sky-50/70 dark:bg-sky-950/30 border-sky-200/70 dark:border-sky-800/60'
                              : 'bg-emerald-50/70 dark:bg-emerald-950/30 border-emerald-200/60 dark:border-emerald-800/60'
                          }`}
                        >
                          <span
                            className={`font-bold ${
                              s.isCoveredByCredit
                                ? 'text-sky-700 dark:text-sky-300'
                                : 'text-emerald-600 dark:text-emerald-400'
                            }`}
                          >
                            {s.isCoveredByCredit ? (
                              <>✓ {s.from} ➜ {s.to}: {(s.creditUsed ?? s.originalAmount ?? 0).toFixed(2)} € (vom Guthaben)</>
                            ) : s.creditUsed && s.creditUsed > 0.01 ? (
                              <>✓ {s.from} ➜ {s.to}: {s.amount.toFixed(2)} € (+ {s.creditUsed.toFixed(2)} € Guthaben)</>
                            ) : (
                              <>✓ {s.from} ➜ {s.to}: {s.amount.toFixed(2)} €</>
                            )}
                          </span>

                          {s.isCoveredByCredit ? (
                            <Wallet className="w-3.5 h-3.5 text-sky-500 opacity-70" />
                          ) : canUndo ? (
                            <button
                              onClick={() => {
                                const found = settlements.find(
                                  (conf) => conf.from_user === s.from && conf.to_user === s.to && conf.month === currentMonthKey
                                );
                                if (found) handleUndoPayment(found);
                              }}
                              className="p-1 text-slate-400 hover:text-rose-500 transition-colors"
                              title="Zurücknehmen"
                            >
                              <Undo2 className="w-3.5 h-3.5" />
                            </button>
                          ) : (
                            <Lock className="w-3 h-3 text-slate-400 opacity-40" />
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* 3. Salden-Übersicht */}
              <div className="pt-2 border-t border-slate-100 dark:border-slate-800">
                <p className="text-[11px] font-bold text-slate-400 mb-2">Übersicht:</p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {settlementData.balances.map((b) => {
                    const isPlus = b.balance > 0.01;
                    const isMinus = b.balance < -0.01;
                    const isMe = b.userName === currentUser;

                    return (
                      <div
                        key={b.userName}
                        className={`flex items-center justify-between p-2.5 rounded-xl text-xs border transition-all ${
                          isMe
                            ? 'bg-orange-50/80 dark:bg-orange-950/30 border-orange-300 dark:border-orange-800 font-semibold'
                            : 'bg-slate-50 dark:bg-slate-800/40 border-slate-100 dark:border-slate-800'
                        }`}
                      >
                        <span className="font-bold text-slate-800 dark:text-slate-200">
                          {b.userName} {isMe ? '(Du)' : ''}
                        </span>
                        <div className="text-right">
                          <span className="text-[10px] text-slate-400 block">
                            Gezahlt: {b.paid.toFixed(2)} €
                          </span>
                          <span
                            className={`font-black text-xs ${
                              isPlus
                                ? 'text-emerald-600 dark:text-emerald-400'
                                : isMinus
                                ? 'text-rose-600 dark:text-rose-400'
                                : 'text-slate-400'
                            }`}
                          >
                            {isPlus
                              ? `+${b.balance.toFixed(2)} €`
                              : isMinus
                              ? `${b.balance.toFixed(2)} €`
                              : '0.00 €'}
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>

            {/* EXPENSES HISTORY */}
            <div className="bg-white dark:bg-slate-900 rounded-3xl p-5 border border-slate-200 dark:border-slate-800 shadow-sm space-y-3">
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                Einkäufe ({selectedMonthExpenses.length})
              </h3>

              {selectedMonthExpenses.length === 0 ? (
                <p className="text-xs text-slate-400 text-center py-4">
                  Keine Einkäufe.
                </p>
              ) : (
                <div className="space-y-2 max-h-60 overflow-y-auto pr-1">
                  {selectedMonthExpenses.map((exp) => {
                    let dateStr = '';
                    try {
                      dateStr = format(parseISO(exp.created_at), 'd. MMM, HH:mm', { locale: de });
                    } catch {
                      dateStr = '';
                    }
                    const isMyExpense = exp.paid_by === currentUser;

                    return (
                      <div
                        key={exp.id}
                        className="flex items-center justify-between p-3 rounded-2xl bg-slate-50 dark:bg-slate-800/50 border border-slate-100 dark:border-slate-800"
                      >
                        <div>
                          <p className="text-xs font-bold text-slate-900 dark:text-white">
                            {exp.description}
                          </p>
                          <p className="text-[11px] text-slate-500 dark:text-slate-400">
                            {exp.paid_by} {isMyExpense ? '(Du)' : ''} • {dateStr}
                          </p>
                        </div>

                        <div className="flex items-center gap-3">
                          <span className="text-xs font-black text-slate-900 dark:text-white">
                            {Number(exp.amount).toFixed(2)} €
                          </span>

                          {isMyExpense ? (
                            <button
                              onClick={() => handleDeleteExpense(exp)}
                              className="p-1.5 text-slate-300 hover:text-rose-500 active:scale-90 transition-all"
                              title="Löschen"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          ) : (
                            <div className="p-1.5 opacity-20">
                              <Lock className="w-3 h-3 text-slate-400" />
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        )}
      </main>

      {/* ================= MODAL: ADD EXPENSE ================= */}
      {isExpenseModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4 animate-fadeIn">
          <div className="w-full max-w-md bg-white dark:bg-slate-900 rounded-t-3xl sm:rounded-3xl p-6 space-y-4 shadow-2xl border-t sm:border border-slate-200 dark:border-slate-800">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-black text-slate-900 dark:text-white">
                Ausgabe eintragen
              </h3>
              <button
                onClick={() => setIsExpenseModalOpen(false)}
                className="w-8 h-8 rounded-full bg-slate-100 dark:bg-slate-800 flex items-center justify-center text-slate-500"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleAddExpenseSubmit} className="space-y-3.5">
              <div>
                <label className="text-xs font-bold text-slate-600 dark:text-slate-300 block mb-1">
                  Betrag (€)
                </label>
                <input
                  type="text"
                  inputMode="decimal"
                  placeholder="24.99"
                  required
                  value={expenseAmount}
                  onChange={(e) => setExpenseAmount(e.target.value)}
                  className="w-full text-lg font-black px-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
                />
              </div>

              <div>
                <label className="text-xs font-bold text-slate-600 dark:text-slate-300 block mb-1">
                  Beschreibung
                </label>
                <input
                  type="text"
                  placeholder="z. B. Katzenstreu, Futter..."
                  required
                  value={expenseDesc}
                  onChange={(e) => setExpenseDesc(e.target.value)}
                  className="w-full text-xs font-medium px-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
                />
              </div>

              <button
                type="submit"
                disabled={expenseSubmitting}
                className="w-full py-3.5 bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-sm rounded-xl shadow-md active:scale-[0.98] transition-all disabled:opacity-50"
              >
                {expenseSubmitting ? 'Speichern...' : 'Speichern'}
              </button>
            </form>
          </div>
        </div>
      )}

      {/* ================= MODAL: WG-NOTIZ SCHREIBEN / ÄNDERN ================= */}
      {isNoticeModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4 animate-fadeIn">
          <div className="w-full max-w-md bg-white dark:bg-slate-900 rounded-t-3xl sm:rounded-3xl p-5 space-y-4 shadow-2xl border-t sm:border border-slate-200 dark:border-slate-800">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <span className="text-xl">📌</span>
                <div>
                  <h3 className="text-sm font-black text-slate-900 dark:text-white">
                    Notiz für die WG
                  </h3>
                  <p className="text-[11px] text-slate-400">
                    Wird oben im Futter & Klo Tab für alle angezeigt
                  </p>
                </div>
              </div>
              <button
                onClick={() => setIsNoticeModalOpen(false)}
                className="w-8 h-8 rounded-full bg-slate-100 dark:bg-slate-800 flex items-center justify-center text-slate-500 hover:text-slate-700"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveNotice} className="space-y-3.5">
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="text-xs font-bold text-slate-600 dark:text-slate-300">
                    Nachricht
                  </label>
                  <span className="text-[11px] text-orange-600 dark:text-orange-400 font-semibold">
                    Von {currentUser}
                  </span>
                </div>
                <textarea
                  rows={3}
                  required
                  autoFocus
                  placeholder="z. B. Luna hat schon Medizin bekommen, bitte heute Abend nur Trockenfutter..."
                  value={noticeInput}
                  onChange={(e) => setNoticeInput(e.target.value)}
                  className="w-full text-xs font-medium px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-orange-500 resize-none leading-relaxed"
                />
              </div>

              <div className="flex items-center gap-2">
                {latestNotice && (
                  <button
                    type="button"
                    onClick={handleDeleteNotice}
                    className="py-3 px-3.5 rounded-xl border border-rose-200 dark:border-rose-900/60 bg-rose-50 dark:bg-rose-950/40 text-rose-600 dark:text-rose-400 font-bold text-xs flex items-center gap-1.5 active:scale-95 transition-all"
                    title="Notiz entfernen"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Löschen</span>
                  </button>
                )}

                <button
                  type="submit"
                  disabled={isNoticeSubmitting || !noticeInput.trim()}
                  className="flex-1 py-3 bg-gradient-to-r from-orange-500 to-amber-500 hover:from-orange-600 hover:to-amber-600 text-white font-bold text-xs rounded-xl shadow-md active:scale-[0.98] transition-all disabled:opacity-50 flex items-center justify-center gap-1.5"
                >
                  <Check className="w-4 h-4" />
                  <span>{isNoticeSubmitting ? 'Wird gespeichert...' : 'Notiz posten'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ================= MODAL: UHRZEIT ÄNDERN (FUTTER & KLO) ================= */}
      {editingFeeding && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4 animate-fadeIn">
          <div className="w-full max-w-md bg-white dark:bg-slate-900 rounded-t-3xl sm:rounded-3xl p-5 space-y-4 shadow-2xl border-t sm:border border-slate-200 dark:border-slate-800">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <span className="text-xl">{getTypeIcon(editingFeeding.type)}</span>
                <div>
                  <h3 className="text-sm font-black text-slate-900 dark:text-white">
                    Uhrzeit anpassen
                  </h3>
                  <p className="text-[11px] text-slate-400">
                    {getTypeLabel(editingFeeding.type)} eingetragen von {editingFeeding.user_name}
                  </p>
                </div>
              </div>
              <button
                onClick={() => setEditingFeeding(null)}
                className="w-8 h-8 rounded-full bg-slate-100 dark:bg-slate-800 flex items-center justify-center text-slate-500 hover:text-slate-700"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveFeedingTime} className="space-y-4">
              <div>
                <label className="text-xs font-bold text-slate-600 dark:text-slate-300 block mb-1.5">
                  Datum & Uhrzeit
                </label>
                <input
                  type="datetime-local"
                  required
                  value={editFeedingDateTime}
                  onChange={(e) => setEditFeedingDateTime(e.target.value)}
                  className="w-full text-sm font-bold px-3.5 py-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-orange-500"
                />
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setEditingFeeding(null)}
                  className="py-3 px-4 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 font-bold text-xs active:scale-95 transition-all"
                >
                  Abbrechen
                </button>
                <button
                  type="submit"
                  disabled={isSavingFeedingTime || !editFeedingDateTime}
                  className="flex-1 py-3 bg-gradient-to-r from-orange-500 to-amber-500 hover:from-orange-600 hover:to-amber-600 text-white font-bold text-xs rounded-xl shadow-md active:scale-[0.98] transition-all disabled:opacity-50 flex items-center justify-center gap-1.5"
                >
                  <Check className="w-4 h-4" />
                  <span>{isSavingFeedingTime ? 'Wird gespeichert...' : 'Uhrzeit speichern'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ================= MODAL: GUTHABEN / GELD ERHALTEN ================= */}
      {isCreditModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4 animate-fadeIn">
          <div className="w-full max-w-md bg-white dark:bg-slate-900 rounded-t-3xl sm:rounded-3xl p-6 space-y-4 shadow-2xl border-t sm:border border-slate-200 dark:border-slate-800">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-sky-100 dark:bg-sky-950 text-sky-600 dark:text-sky-400 flex items-center justify-center">
                  <Wallet className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-black text-slate-900 dark:text-white">
                    Geld erhalten / Guthaben
                  </h3>
                  <p className="text-[11px] text-slate-400">
                    Wird automatisch mit den Monatskosten verrechnet
                  </p>
                </div>
              </div>
              <button
                onClick={() => setIsCreditModalOpen(false)}
                className="w-8 h-8 rounded-full bg-slate-100 dark:bg-slate-800 flex items-center justify-center text-slate-500"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleAddCreditSubmit} className="space-y-3.5">
              <div>
                <label className="text-xs font-bold text-slate-600 dark:text-slate-300 block mb-1.5">
                  Von wem hast du ({currentUser}) Geld bekommen?
                </label>
                <div className="grid grid-cols-3 gap-2">
                  {EXPENSE_USERS.filter((u) => u !== currentUser).map((u) => (
                    <button
                      key={u}
                      type="button"
                      onClick={() => setCreditFromUser(u)}
                      className={`py-2.5 px-2 rounded-xl text-xs font-bold border transition-all ${
                        creditFromUser === u
                          ? 'bg-sky-600 text-white border-sky-600 shadow-sm'
                          : 'bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700'
                      }`}
                    >
                      {u}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="text-xs font-bold text-slate-600 dark:text-slate-300 block mb-1">
                  Betrag (€)
                </label>
                <input
                  type="text"
                  inputMode="decimal"
                  placeholder="40.00"
                  required
                  value={creditAmount}
                  onChange={(e) => setCreditAmount(e.target.value)}
                  className="w-full text-lg font-black px-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-sky-500"
                />
              </div>

              <div>
                <label className="text-xs font-bold text-slate-600 dark:text-slate-300 block mb-1">
                  Notiz (optional)
                </label>
                <input
                  type="text"
                  placeholder="z. B. Vorschuss, geliehen..."
                  value={creditNote}
                  onChange={(e) => setCreditNote(e.target.value)}
                  className="w-full text-xs font-medium px-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-sky-500"
                />
              </div>

              <button
                type="submit"
                disabled={creditSubmitting}
                className="w-full py-3.5 bg-sky-600 hover:bg-sky-700 text-white font-bold text-sm rounded-xl shadow-md active:scale-[0.98] transition-all disabled:opacity-50"
              >
                {creditSubmitting ? 'Speichern...' : 'Guthaben speichern'}
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
