import { Ionicons } from '@expo/vector-icons'
import React, { useEffect, useMemo, useState } from 'react'
import { Image, Modal, StyleSheet, Text, TouchableOpacity, View } from 'react-native'
import Svg, { Circle, Rect } from 'react-native-svg'

import { COLORS } from '@/components/square/squareColors'

export interface ChaosParticipant {
  id: string
  name: string
  avatarUrl?: string | null
}

interface Props {
  visible: boolean
  participants: ChaosParticipant[]
  onClose: () => void
  /** Called on Save with whole-number percentages that sum to 100. */
  onSave: (percentages: Record<string, number>) => void
}

/** Blobby X mark (Figma 3:60787) drawn from two rounded bars + four knobs. */
function ChaosMark({ size = 190 }: { size?: number }) {
  const arm = size * 0.72
  const knob = size * 0.19
  const c = size / 2
  const off = arm / 2 - knob * 0.28
  return (
    <Svg width={size} height={size}>
      <Rect
        x={c - arm / 2}
        y={c - knob / 2}
        width={arm}
        height={knob}
        rx={knob / 2}
        fill={COLORS.ink}
        transform={`rotate(24 ${c} ${c})`}
      />
      <Rect
        x={c - arm / 2}
        y={c - knob / 2}
        width={arm}
        height={knob}
        rx={knob / 2}
        fill={COLORS.ink}
        transform={`rotate(-24 ${c} ${c})`}
      />
      <Circle cx={c - off} cy={c - off * 0.52} r={knob} fill={COLORS.ink} />
      <Circle cx={c + off} cy={c - off * 0.52} r={knob} fill={COLORS.ink} />
      <Circle cx={c - off} cy={c + off * 0.52} r={knob} fill={COLORS.ink} />
      <Circle cx={c + off} cy={c + off * 0.52} r={knob} fill={COLORS.ink} />
    </Svg>
  )
}

/**
 * "Chaos split" — Figma 3:60787 / 3:60938. Hit the mark, watch random
 * percentages roll in per member, then save them as a percentage split.
 */
export default function ChaosSplitModal({ visible, participants, onClose, onSave }: Props) {
  const [rolled, setRolled] = useState(false)
  const [percentages, setPercentages] = useState<Record<string, number>>({})
  const [rolling, setRolling] = useState(false)

  useEffect(() => {
    if (visible) {
      setRolled(false)
      setRolling(false)
      setPercentages({})
    }
  }, [visible])

  const members = useMemo(() => participants.slice(0, 10), [participants])

  const roll = () => {
    if (rolling || members.length < 2) return
    setRolling(true)
    // random weights -> whole percentages that sum to exactly 100
    const weights = members.map(() => Math.random() + 0.15)
    const total = weights.reduce((a, b) => a + b, 0)
    const raw = weights.map(w => Math.floor((w / total) * 100))
    let remainder = 100 - raw.reduce((a, b) => a + b, 0)
    const order = members.map((_, i) => i).sort(() => Math.random() - 0.5)
    let oi = 0
    while (remainder > 0) {
      raw[order[oi % order.length]] += 1
      remainder -= 1
      oi += 1
    }
    const result: Record<string, number> = {}
    members.forEach((m, i) => {
      result[m.id] = raw[i]
    })
    // brief slot-machine pause so the dots are visible, then reveal
    setTimeout(() => {
      setPercentages(result)
      setRolling(false)
      setRolled(true)
    }, 900)
  }

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <View style={s.overlay}>
        <TouchableOpacity style={s.backBtn} onPress={onClose}>
          <Ionicons name="chevron-back" size={24} color={COLORS.blue} />
          <Text style={s.backText}>Back</Text>
        </TouchableOpacity>

        {!rolled ? (
          <View style={s.centerBlock}>
            <View style={s.markGlow}>
              <ChaosMark />
            </View>
            <Text style={s.title}>Chaos split</Text>
            <Text style={s.copy}>Pure randomness decides everyone&apos;s share of the bill.</Text>
            <TouchableOpacity
              style={[s.actionBtn, rolling && { opacity: 0.5 }]}
              onPress={roll}
              disabled={rolling}
              activeOpacity={0.85}
            >
              <Text style={s.actionBtnText}>{rolling ? 'Rolling…' : 'Hit it'}</Text>
            </TouchableOpacity>
          </View>
        ) : (
          <View style={s.resultBlock}>
            {members.map(m => (
              <View key={m.id} style={s.memberRow}>
                {m.avatarUrl ? (
                  <View style={s.avatarClip}>
                    <Image source={{ uri: m.avatarUrl }} style={s.avatar} />
                  </View>
                ) : (
                  <View style={[s.avatarClip, s.avatarFallback]}>
                    <Text style={s.initials}>
                      {m.name
                        .split(' ')
                        .map(x => x[0])
                        .slice(0, 2)
                        .join('')
                        .toUpperCase()}
                    </Text>
                  </View>
                )}
                <View style={s.memberMeta}>
                  <Text style={s.memberName} numberOfLines={1}>
                    {m.name}
                  </Text>
                  {percentages[m.id] !== undefined ? (
                    <Text style={s.memberPct}>{percentages[m.id].toFixed(2)}%</Text>
                  ) : (
                    <View style={s.dotRow}>
                      {[0, 1, 2].map(d => (
                        <View key={d} style={s.dot} />
                      ))}
                    </View>
                  )}
                </View>
              </View>
            ))}
            <Text style={s.resultCopy}>
              Chaos has spoken. Save to apply these shares to the expense.
            </Text>
            <TouchableOpacity
              style={s.actionBtn}
              onPress={() => onSave(percentages)}
              activeOpacity={0.85}
            >
              <Text style={s.actionBtnText}>Save</Text>
            </TouchableOpacity>
          </View>
        )}
      </View>
    </Modal>
  )
}

const s = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: '#FBFCFF',
  },
  backBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 54,
    marginLeft: 16,
  },
  backText: {
    fontFamily: 'Nunito_700Bold',
    fontSize: 18,
    color: COLORS.blue,
    marginLeft: 2,
  },
  centerBlock: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 32,
  },
  markGlow: {
    width: 250,
    height: 250,
    borderRadius: 125,
    backgroundColor: COLORS.greenSoft,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 20,
  },
  title: {
    fontFamily: 'Nunito_700Bold',
    fontSize: 30,
    color: COLORS.ink,
  },
  copy: {
    fontFamily: 'Nunito_400Regular',
    fontSize: 15,
    lineHeight: 21,
    color: COLORS.gray,
    textAlign: 'center',
    marginTop: 8,
  },
  actionBtn: {
    backgroundColor: COLORS.ink,
    borderRadius: 14,
    height: 46,
    paddingHorizontal: 26,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 20,
  },
  actionBtnText: {
    fontFamily: 'Nunito_700Bold',
    fontSize: 15,
    color: '#FFFFFF',
  },
  resultBlock: {
    flex: 1,
    paddingHorizontal: 24,
    paddingTop: 90,
  },
  memberRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: '#E2E2E2',
  },
  avatarClip: {
    width: 56,
    height: 56,
    borderRadius: 28,
    overflow: 'hidden',
    backgroundColor: '#EAF3FF',
  },
  avatar: {
    width: 56,
    height: 56,
  },
  avatarFallback: {
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#CFE0F7',
  },
  initials: {
    fontFamily: 'Nunito_700Bold',
    fontSize: 17,
    color: COLORS.blue,
  },
  memberMeta: {
    flex: 1,
    marginLeft: 14,
  },
  memberName: {
    fontFamily: 'Nunito_400Regular',
    fontSize: 17,
    color: COLORS.ink,
  },
  memberPct: {
    fontFamily: 'Nunito_800ExtraBold',
    fontSize: 24,
    lineHeight: 30,
    color: COLORS.ink,
  },
  dotRow: {
    flexDirection: 'row',
    gap: 5,
    marginTop: 6,
  },
  dot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: COLORS.green,
  },
  resultCopy: {
    fontFamily: 'Nunito_400Regular',
    fontSize: 14,
    lineHeight: 20,
    color: COLORS.gray,
    textAlign: 'center',
    marginTop: 26,
  },
})
