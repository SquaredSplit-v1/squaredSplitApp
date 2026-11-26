import { Ionicons } from '@expo/vector-icons'
import { useFocusEffect } from 'expo-router'
import React, { useCallback, useMemo, useState } from 'react'
import {
  ActivityIndicator,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import Svg, { Path, Rect as SvgRect } from 'react-native-svg'
import Toast from 'react-native-toast-message'

import { formatAmount, type Currency } from '@/lib/currency'
import { supabase } from '@/lib/supabase/client'
import { useAuthStore } from '@/store/authStore'
import { useCurrencyStore } from '@/store/currencyStore'

// Chart geometry (module scope — the stylesheet also uses these).
const W = 330
const H = 120

// Palette sampled from the Figma Squarer frames (3:45265 / 3:45428 / 3:45155).
const C = {
  ink: '#141414',
  gray: '#6B6B6B',
  grayLight: '#9CA3AF',
  blue: '#3273CD',
  blueSoft: '#A9CBF5',
  green: '#B5CC5E',
  greenSoft: '#EAF0CB',
  tan: '#E4C08A',
  orange: '#E08A3C',
  screenBg: '#F3F4F5',
  hintBg: '#EAF3FF',
}

type Metric = 'cashflow' | 'refined' | 'analytics'
type Period = 'monthly' | 'yearly'

interface ExpenseRow {
  id: string
  description: string
  amount: number
  category: string | null
  paid_by: string
  created_at: string
  due_date: string | null
  expense_participants: {
    user_id: string
    share_amount: number
    is_settled: boolean | null
  }[]
}

interface BufferCard {
  key: string
  friendId: string
  friendName: string
  description: string
  daysOverdue: number
  share: number
  notified: boolean
}

const METRICS: { id: Metric; label: string }[] = [
  { id: 'cashflow', label: 'Cash flow' },
  { id: 'refined', label: 'Refined spending' },
  { id: 'analytics', label: 'Analytics' },
]

const startIso = (p: Period) => {
  const d = new Date()
  if (p === 'monthly') d.setDate(d.getDate() - 29)
  else d.setMonth(d.getMonth() - 11)
  d.setHours(0, 0, 0, 0)
  return d.toISOString()
}

/**
 * Squarer tab — Figma 3:45265 / 3:45428 / 3:45559 / 3:45155.
 * Welcome header, metric select + period toggle, cash-flow wave chart,
 * share/owe split bars, category breakdown, "Buffer magic" auto-nudges for
 * overdue debts and the Trophy case.
 */
export default function SquarerScreen() {
  const insets = useSafeAreaInsets()
  const userId = useAuthStore(s => s.user?.id)

  const [metric, setMetric] = useState<Metric>('cashflow')
  const [metricOpen, setMetricOpen] = useState(false)
  const [period, setPeriod] = useState<Period>('monthly')
  const [rows, setRows] = useState<ExpenseRow[]>([])
  const [balances, setBalances] = useState<{ friend_id: string; net_balance: number }[]>([])
  const [buffer, setBuffer] = useState<BufferCard[]>([])
  const [isLoading, setIsLoading] = useState(true)
  const [isRefreshing, setIsRefreshing] = useState(false)
  const { current: currency } = useCurrencyStore()

  const load = useCallback(async () => {
    if (!userId) {
      setRows([])
      setBuffer([])
      setIsLoading(false)
      return
    }
    setIsLoading(true)
    try {
      const since = startIso(period)
      // Expenses I paid + expenses I share — merged and de-duplicated.
      const [paidRes, sharedRes, overdueRes, overviewRes] = await Promise.all([
        supabase
          .from('expenses')
          .select(
            'id, description, amount, category, paid_by, created_at, due_date, expense_participants(user_id, share_amount, is_settled)'
          )
          .eq('paid_by', userId)
          .gte('created_at', since),
        supabase
          .from('expenses')
          .select(
            'id, description, amount, category, paid_by, created_at, due_date, expense_participants!inner(user_id, share_amount, is_settled)'
          )
          .eq('expense_participants.user_id', userId)
          .gte('created_at', since),
        // SECURITY DEFINER RPC — sees both sides of each shared expense
        // (the embedded select above is RLS-limited to my own participant row).
        // get_overdue_debts is newer than the generated Database types.
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        (supabase as any).rpc('get_overdue_debts'),
        // all-time net balance per friend → drives the share/owe split bars
        supabase.rpc('get_friends_overview', { p_user_id: userId }),
      ])
      if (paidRes.error) console.warn('[squarer] paid query', paidRes.error.message)
      if (sharedRes.error) console.warn('[squarer] shared query', sharedRes.error.message)
      const map = new Map<string, ExpenseRow>()
      for (const r of [...(paidRes.data ?? []), ...(sharedRes.data ?? [])]) {
        map.set(r.id, r as ExpenseRow)
      }
      setRows(Array.from(map.values()))

      // ── Buffer magic — overdue debts where I'm the creditor.
      // Sourced from the get_overdue_debts RPC: RLS hides other members'
      // participant rows from the plain embedded select.
      const cards: BufferCard[] = []
      for (const f of (overdueRes.data ?? []) as {
        expense_id: string
        friend_id: string
        friend_name: string
        expense_title: string
        share_amount: number
        days_overdue: number
      }[]) {
        cards.push({
          key: `${f.expense_id}:${f.friend_id}`,
          friendId: f.friend_id,
          friendName: f.friend_name,
          description: f.expense_title,
          daysOverdue: f.days_overdue,
          share: Number(f.share_amount),
          notified: false,
        })
      }
      cards.sort((a, b) => b.daysOverdue - a.daysOverdue)
      setBuffer(cards.slice(0, 4))
      setBalances(
        ((overviewRes.data ?? []) as { friend_id: string; net_balance: number | null }[]).map(
          b => ({ friend_id: b.friend_id, net_balance: Number(b.net_balance ?? 0) })
        )
      )
    } finally {
      setIsLoading(false)
    }
  }, [period, userId])

  useFocusEffect(
    useCallback(() => {
      void load()
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [period, userId])
  )

  // ── Derived series ────────────────────────────────────────────────────────

  const series = useMemo(() => {
    const buckets: { label: string; paid: number; owed: number }[] = []
    if (period === 'monthly') {
      for (let i = 29; i >= 0; i--) {
        const d = new Date()
        d.setDate(d.getDate() - i)
        buckets.push({ label: `${d.getDate()}/${d.getMonth() + 1}`, paid: 0, owed: 0 })
      }
    } else {
      for (let i = 11; i >= 0; i--) {
        const d = new Date()
        d.setMonth(d.getMonth() - i)
        buckets.push({
          label: d.toLocaleString('en', { month: 'short' }),
          paid: 0,
          owed: 0,
        })
      }
    }
    for (const r of rows) {
      const d = new Date(r.created_at)
      let idx: number
      if (period === 'monthly') {
        idx = 29 - Math.floor((Date.now() - d.getTime()) / 86400000)
      } else {
        idx =
          11 -
          ((new Date().getFullYear() - d.getFullYear()) * 12 + new Date().getMonth() - d.getMonth())
      }
      if (idx < 0 || idx >= buckets.length) continue
      const mine = (r.expense_participants ?? []).find(p => p.user_id === userId)
      const myShare = mine?.share_amount ?? 0
      if (r.paid_by === userId) buckets[idx].paid += r.amount
      if (r.paid_by !== userId) buckets[idx].owed += myShare
    }
    return buckets
  }, [rows, period, userId])

  const totals = useMemo(() => {
    // to-receive / to-pay come from the SECURITY DEFINER get_friends_overview
    // RPC (all-time net per friend) — plain participant selects are RLS-
    // limited to my own row.
    let toReceive = 0
    let toPay = 0
    for (const b of balances) {
      if (b.net_balance > 0) toReceive += b.net_balance
      else toPay += Math.abs(b.net_balance)
    }
    let spend = 0
    const byCategory = new Map<string, number>()
    for (const r of rows) {
      const mine = (r.expense_participants ?? []).find(p => p.user_id === userId)
      const myShare = mine?.share_amount ?? 0
      spend += myShare
      const cat = r.category ?? 'general'
      byCategory.set(cat, (byCategory.get(cat) ?? 0) + myShare)
    }
    const categories = Array.from(byCategory.entries())
      .map(([cat, v]) => ({ cat, v }))
      .sort((a, b) => b.v - a.v)
      .slice(0, 5)
    const catTotal = categories.reduce((a, b) => a + b.v, 0) || 1
    return {
      toReceive,
      toPay,
      spend,
      balance: toReceive - toPay,
      categories: categories.map(c => ({
        label: c.cat.charAt(0).toUpperCase() + c.cat.slice(1),
        pct: Math.round((c.v / catTotal) * 100),
      })),
    }
  }, [rows, balances, userId])

  const trophies = useMemo<
    {
      id: string
      name: string
      icon: React.ComponentProps<typeof Ionicons>['name']
      earned: boolean
    }[]
  >(
    () => [
      {
        id: 'flash',
        name: 'The Flash',
        icon: 'flash',
        earned: rows.some(r =>
          (r.expense_participants ?? []).some(p => p.user_id === userId && p.is_settled)
        ),
      },
      {
        id: 'sugar',
        name: 'Sugar Parent',
        icon: 'heart',
        earned: rows.filter(r => r.paid_by === userId).length >= 5,
      },
      { id: 'owl', name: 'Night Owl', icon: 'moon', earned: false },
      { id: 'whale', name: 'Big Fish', icon: 'water', earned: false },
      { id: 'hand', name: 'Good Hand', icon: 'hand-left', earned: false },
      { id: 'rose', name: 'Gentle Soul', icon: 'rose', earned: false },
      { id: 'star', name: 'All Star', icon: 'star', earned: false },
      { id: 'rocket', name: 'Rocket', icon: 'rocket', earned: false },
    ],
    [rows, userId]
  )

  const notifyFriend = async (card: BufferCard) => {
    if (!userId) return
    // activity_feed RLS blocks cross-user inserts — the nudge goes through
    // the create_friend_nudge RPC (validates the caller is a net creditor).
    const { error } = await (supabase as any).rpc('create_friend_nudge', {
      p_friend: card.friendId,
      p_message: `Squarer reminder: ${card.description} has been overdue for ${card.daysOverdue} days.`,
    })
    if (error) {
      Toast.show({ type: 'error', text1: 'Could not send the nudge', text2: error.message })
      return
    }
    setBuffer(prev => prev.map(c => (c.key === card.key ? { ...c, notified: true } : c)))
    Toast.show({ type: 'success', text1: `${card.friendName.split(' ')[0]} notified` })
  }

  const fmt = (v: number) => formatAmount(v, currency)

  // ── Chart geometry ────────────────────────────────────────────────────────

  const wavePath = (values: number[], max: number, close: boolean) => {
    if (values.length < 2) return ''
    const step = W / (values.length - 1)
    const pts = values.map((v, i) => [i * step, H - (v / max) * (H - 8) - 4])
    let d = `M ${pts[0][0]} ${pts[0][1]}`
    for (let i = 1; i < pts.length; i++) {
      const [x0, y0] = pts[i - 1]
      const [x1, y1] = pts[i]
      const mx = (x0 + x1) / 2
      d += ` C ${mx} ${y0}, ${mx} ${y1}, ${x1} ${y1}`
    }
    if (close) d += ` L ${W} ${H} L 0 ${H} Z`
    return d
  }

  const maxBucket = Math.max(1, ...series.map(b => Math.max(b.paid, b.owed)))

  return (
    <View style={[s.screen, { paddingTop: insets.top }]}>
      <ScrollView
        contentContainerStyle={[s.content, { paddingBottom: insets.bottom + 110 }]}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={isRefreshing}
            onRefresh={() => {
              setIsRefreshing(true)
              void load().then(() => setIsRefreshing(false))
            }}
          />
        }
      >
        <Text style={s.title}>{'Hi!\nWelcome to Squarer'}</Text>

        {/* ── Controls ── */}
        <View style={s.controls}>
          <TouchableOpacity style={s.metricBtn} onPress={() => setMetricOpen(v => !v)}>
            <Ionicons name="stats-chart" size={15} color={C.blue} />
            <Text style={s.metricText}>{METRICS.find(m => m.id === metric)?.label}</Text>
            <Ionicons name="chevron-down" size={15} color={C.blue} />
          </TouchableOpacity>
          <View style={s.segment}>
            {(['monthly', 'yearly'] as Period[]).map(p => (
              <TouchableOpacity
                key={p}
                style={[s.segmentBtn, period === p && s.segmentBtnActive]}
                onPress={() => setPeriod(p)}
              >
                <Text style={[s.segmentText, period === p && s.segmentTextActive]}>
                  {p === 'monthly' ? 'Monthly' : 'Yearly'}
                </Text>
              </TouchableOpacity>
            ))}
          </View>
        </View>
        {metricOpen && (
          <View style={s.metricMenu}>
            {METRICS.map(m => (
              <TouchableOpacity
                key={m.id}
                style={s.metricMenuItem}
                onPress={() => {
                  setMetric(m.id)
                  setMetricOpen(false)
                }}
              >
                <Text style={[s.metricMenuText, metric === m.id && { color: C.blue }]}>
                  {m.label}
                </Text>
              </TouchableOpacity>
            ))}
          </View>
        )}

        {isLoading ? (
          <View style={s.loadingWrap}>
            <ActivityIndicator color={C.gray} />
          </View>
        ) : (
          <>
            {/* ── Chart ── */}
            {metric === 'analytics' ? (
              <View style={s.chartCard}>
                <Text style={s.analyticsTitle}>Analytics</Text>
                <Text style={s.analyticsSub}>Balance to square</Text>
                <Text
                  style={[
                    s.analyticsBalance,
                    { color: totals.balance >= 0 ? '#2F9E5F' : C.orange },
                  ]}
                >
                  {fmt(Math.abs(totals.balance))}
                </Text>
                <View style={s.barChartRow}>
                  <View style={s.barYAxis}>
                    {['60k', '50k', '20k', '10k', '5k'].map(t => (
                      <Text key={t} style={s.barYLabel}>
                        {t}
                      </Text>
                    ))}
                  </View>
                  <Svg width={W - 40} height={H + 10}>
                    {series.map((b, i) => {
                      const bw = 5
                      const gap = (W - 40) / series.length
                      const x = i * gap + gap / 2 - bw - 1
                      const hp = Math.max(2, (b.paid / maxBucket) * H)
                      const ho = Math.max(2, (b.owed / maxBucket) * H)
                      return (
                        <React.Fragment key={i}>
                          <SvgRect
                            x={x}
                            y={H - hp}
                            width={bw}
                            height={hp}
                            rx={2}
                            fill={C.blueSoft}
                          />
                          <SvgRect
                            x={x + bw + 2}
                            y={H - ho}
                            width={bw}
                            height={ho}
                            rx={2}
                            fill={C.green}
                          />
                        </React.Fragment>
                      )
                    })}
                  </Svg>
                </View>
              </View>
            ) : (
              <View style={s.chartCard}>
                <Svg width={W} height={H}>
                  {metric === 'refined' && (
                    <>
                      <Path
                        d={wavePath(
                          series.map(b => b.paid),
                          maxBucket,
                          true
                        )}
                        fill={C.green}
                        opacity={0.55}
                      />
                      <Path
                        d={wavePath(
                          series.map(b => b.owed),
                          maxBucket,
                          true
                        )}
                        fill={C.tan}
                        opacity={0.55}
                      />
                    </>
                  )}
                  {metric === 'cashflow' && (
                    <Path
                      d={wavePath(
                        series.map(b => Math.max(0.001, b.paid - b.owed)),
                        maxBucket,
                        true
                      )}
                      fill={C.blueSoft}
                    />
                  )}
                </Svg>
                {metric === 'refined' && (
                  <>
                    <View style={s.totalRow}>
                      <Text style={s.totalLabel}>Total shares</Text>
                      <Text style={s.totalPct}>
                        {Math.round(
                          (totals.toReceive / Math.max(1, totals.toReceive + totals.toPay)) * 100
                        )}
                        %
                      </Text>
                    </View>
                    <View style={s.track}>
                      <View
                        style={[
                          s.trackFill,
                          {
                            width: `${Math.round(
                              (totals.toReceive / Math.max(1, totals.toReceive + totals.toPay)) *
                                100
                            )}%`,
                            backgroundColor: C.orange,
                          },
                        ]}
                      />
                    </View>
                    <View style={s.totalRow}>
                      <Text style={s.totalLabel}>Total owes</Text>
                      <Text style={s.totalPct}>
                        {Math.round(
                          (totals.toPay / Math.max(1, totals.toReceive + totals.toPay)) * 100
                        )}
                        %
                      </Text>
                    </View>
                    <View style={s.track}>
                      <View
                        style={[
                          s.trackFill,
                          {
                            width: `${Math.round(
                              (totals.toPay / Math.max(1, totals.toReceive + totals.toPay)) * 100
                            )}%`,
                            backgroundColor: C.green,
                          },
                        ]}
                      />
                    </View>
                  </>
                )}
                <View style={s.hintChip}>
                  <Ionicons name="pulse" size={14} color={C.blue} />
                  <Text style={s.hintText}>
                    Tap a section of the wave to visualize your{' '}
                    <Text style={s.hintBold}>Social Category Heatmap</Text>
                  </Text>
                </View>
              </View>
            )}

            {/* ── Category bars (cash flow view, per Figma 3:45265) ── */}
            {metric === 'cashflow' && totals.categories.length > 0 && (
              <View style={s.catWrap}>
                {totals.categories.map(c => (
                  <View key={c.label} style={s.catBlock}>
                    <View style={s.catHead}>
                      <Text style={s.catLabel}>{c.label}</Text>
                      <Text style={s.catPct}>{c.pct}%</Text>
                    </View>
                    <View style={s.track}>
                      <View
                        style={[s.trackFill, { width: `${c.pct}%`, backgroundColor: C.green }]}
                      />
                    </View>
                  </View>
                ))}
              </View>
            )}

            <View style={s.divider} />

            {/* ── Buffer magic ── */}
            <View style={s.sectionHead}>
              <Text style={s.sectionTitle}>Buffer magic</Text>
              <Ionicons name="arrow-down" size={18} color={C.gray} />
            </View>
            <Text style={s.sectionCopy}>
              Squarer watches your debts and nudges friends before they go stale.
            </Text>
            {buffer.length === 0 ? (
              <Text style={s.emptyText}>Nothing overdue — your buffers are all fresh. ✨</Text>
            ) : (
              buffer.map(card => (
                <View key={card.key} style={s.bufferCard}>
                  <View style={s.bufferHead}>
                    <Ionicons name="sparkles" size={14} color={C.ink} />
                    <Text style={s.bufferTitle}>Squarer</Text>
                    <TouchableOpacity
                      onPress={() => setBuffer(prev => prev.filter(c => c.key !== card.key))}
                    >
                      <Ionicons name="close" size={16} color={C.gray} />
                    </TouchableOpacity>
                  </View>
                  <Text style={s.bufferBody}>
                    Squarer automatically detected a {card.daysOverdue}-day old debt —{' '}
                    {card.friendName.split(' ')[0]} owes you {fmt(card.share)} for “
                    {card.description}”.
                  </Text>
                  <TouchableOpacity
                    style={[s.notifyChip, card.notified && { opacity: 0.75 }]}
                    onPress={() => void notifyFriend(card)}
                    disabled={card.notified}
                  >
                    <Ionicons
                      name={card.notified ? 'checkmark' : 'notifications-outline'}
                      size={12}
                      color={C.ink}
                    />
                    <Text style={s.notifyText}>
                      {card.notified
                        ? `${card.friendName.split(' ')[0]} notified`
                        : `Notify ${card.friendName.split(' ')[0]}`}
                    </Text>
                  </TouchableOpacity>
                </View>
              ))
            )}

            <View style={s.divider} />

            {/* ── Trophy case ── */}
            <Text style={s.sectionTitle}>Trophy case</Text>
            <Text style={s.sectionCopy}>Collect and show off your feats!</Text>
            <View style={s.trophyGrid}>
              {trophies.map(t => (
                <View key={t.id} style={s.trophyCell}>
                  <View style={[s.trophyCircle, !t.earned && s.trophyLocked]}>
                    <Ionicons name={t.icon} size={22} color={t.earned ? '#3D4520' : C.grayLight} />
                  </View>
                  <Text style={[s.trophyName, !t.earned && { color: C.grayLight }]}>{t.name}</Text>
                </View>
              ))}
            </View>
          </>
        )}
      </ScrollView>
    </View>
  )
}

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: C.screenBg },
  content: { paddingHorizontal: 24 },
  title: {
    fontFamily: 'Nunito_800ExtraBold',
    fontSize: 30,
    lineHeight: 38,
    color: C.ink,
    marginTop: 14,
  },
  controls: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 16,
  },
  metricBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#B7D2F2',
    borderRadius: 14,
    height: 40,
    paddingHorizontal: 12,
  },
  metricText: {
    fontFamily: 'Nunito_600SemiBold',
    fontSize: 14,
    color: C.blue,
  },
  metricMenu: {
    backgroundColor: '#FFFFFF',
    borderRadius: 14,
    marginTop: 6,
    paddingVertical: 4,
    elevation: 4,
  },
  metricMenuItem: { paddingHorizontal: 14, paddingVertical: 10 },
  metricMenuText: { fontFamily: 'Nunito_600SemiBold', fontSize: 15, color: C.ink },
  segment: {
    flexDirection: 'row',
    backgroundColor: '#D6E7FB',
    borderRadius: 14,
    padding: 3,
  },
  segmentBtn: {
    paddingHorizontal: 14,
    height: 34,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
  },
  segmentBtnActive: { backgroundColor: C.blue },
  segmentText: { fontFamily: 'Nunito_700Bold', fontSize: 14, color: C.blue },
  segmentTextActive: { color: '#FFFFFF' },
  loadingWrap: { alignItems: 'center', paddingVertical: 80 },
  chartCard: {
    backgroundColor: '#FBFCFF',
    borderRadius: 18,
    marginTop: 18,
    paddingHorizontal: 12,
    paddingVertical: 16,
  },
  analyticsTitle: {
    fontFamily: 'Nunito_800ExtraBold',
    fontSize: 24,
    color: C.ink,
  },
  analyticsSub: { fontFamily: 'Nunito_400Regular', fontSize: 15, color: C.gray, marginTop: 2 },
  analyticsBalance: {
    fontFamily: 'Nunito_800ExtraBold',
    fontSize: 22,
    marginBottom: 10,
  },
  barChartRow: { flexDirection: 'row', alignItems: 'flex-end' },
  barYAxis: { justifyContent: 'space-between', height: H + 10, marginRight: 4 },
  barYLabel: { fontFamily: 'Nunito_400Regular', fontSize: 9, color: C.grayLight },
  totalRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 12,
  },
  totalLabel: { fontFamily: 'Nunito_400Regular', fontSize: 15, color: C.ink },
  totalPct: { fontFamily: 'Nunito_700Bold', fontSize: 15, color: C.ink },
  track: {
    height: 5,
    borderRadius: 3,
    backgroundColor: '#E4E4E4',
    marginTop: 6,
  },
  trackFill: { height: 5, borderRadius: 3 },
  hintChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: C.hintBg,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    marginTop: 14,
  },
  hintText: {
    flex: 1,
    fontFamily: 'Nunito_400Regular',
    fontSize: 12,
    lineHeight: 17,
    color: C.ink,
  },
  hintBold: { fontFamily: 'Nunito_700Bold' },
  catWrap: { marginTop: 16 },
  catBlock: { marginBottom: 14 },
  catHead: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 6,
  },
  catLabel: { fontFamily: 'Nunito_400Regular', fontSize: 15, color: C.ink },
  catPct: { fontFamily: 'Nunito_700Bold', fontSize: 15, color: C.ink },
  divider: { height: 1, backgroundColor: '#E0E0E0', marginTop: 22, marginBottom: 20 },
  sectionHead: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  sectionTitle: {
    fontFamily: 'Nunito_800ExtraBold',
    fontSize: 24,
    color: C.ink,
    marginBottom: 6,
  },
  sectionCopy: {
    fontFamily: 'Nunito_400Regular',
    fontSize: 14,
    lineHeight: 20,
    color: C.gray,
    marginBottom: 14,
  },
  emptyText: { fontFamily: 'Nunito_400Regular', fontSize: 14, color: C.gray },
  bufferCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 14,
    padding: 12,
    marginBottom: 10,
  },
  bufferHead: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginBottom: 6,
  },
  bufferTitle: { fontFamily: 'Nunito_700Bold', fontSize: 14, color: C.ink, flex: 1 },
  bufferBody: {
    fontFamily: 'Nunito_400Regular',
    fontSize: 13,
    lineHeight: 18,
    color: C.ink,
    marginBottom: 8,
  },
  notifyChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    alignSelf: 'flex-start',
    backgroundColor: C.greenSoft,
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  notifyText: { fontFamily: 'Nunito_600SemiBold', fontSize: 12, color: C.ink },
  trophyGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    marginTop: 8,
  },
  trophyCell: { width: '25%', alignItems: 'center', marginBottom: 16 },
  trophyCircle: {
    width: 52,
    height: 52,
    borderRadius: 26,
    backgroundColor: C.green,
    alignItems: 'center',
    justifyContent: 'center',
  },
  trophyLocked: { backgroundColor: '#E5E7EB' },
  trophyName: {
    fontFamily: 'Nunito_600SemiBold',
    fontSize: 12,
    color: C.ink,
    marginTop: 6,
  },
})
