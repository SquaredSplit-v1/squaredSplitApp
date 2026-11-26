import { Ionicons } from '@expo/vector-icons'
import React, { useEffect, useMemo, useRef, useState } from 'react'
import {
  Animated,
  Easing,
  Image,
  Modal,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native'
import Svg, { Circle } from 'react-native-svg'

import { COLORS } from '@/components/square/squareColors'

export interface RouletteParticipant {
  id: string
  name: string
  avatarUrl?: string | null
}

interface Props {
  visible: boolean
  participants: RouletteParticipant[]
  onClose: () => void
  /** Called once a winner is confirmed with "Save as expense". */
  onSave: (winnerId: string) => void
}

/**
 * "Winner pays the whole bill" — Figma 3:60734 / 3:60831.
 * A ring of member avatars spins and lands on one person; saving creates an
 * expense where the winner paid for everyone.
 */
export default function SquareRouletteModal({ visible, participants, onClose, onSave }: Props) {
  const ringRotation = useRef(new Animated.Value(0)).current
  const [spinning, setSpinning] = useState(false)
  const [winner, setWinner] = useState<RouletteParticipant | null>(null)

  // Reset whenever the modal reopens
  useEffect(() => {
    if (visible) {
      setWinner(null)
      setSpinning(false)
      ringRotation.setValue(0)
    }
  }, [visible, ringRotation])

  const slots = useMemo(() => participants.slice(0, 12), [participants])
  const RADIUS = 128

  const spin = () => {
    if (spinning || slots.length === 0) return
    const pick = slots[Math.floor(Math.random() * slots.length)]
    const slotAngle = 360 / slots.length
    // Land with the winner's slot under the top pointer; add 5 full turns.
    const target = 360 * 5 + (360 - slots.indexOf(pick) * slotAngle)
    setSpinning(true)
    Animated.timing(ringRotation, {
      toValue: target,
      duration: 3200,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    }).start(() => {
      setSpinning(false)
      setWinner(pick)
    })
  }

  const firstName = winner?.name.split(' ')[0] ?? ''

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <View style={s.overlay}>
        <TouchableOpacity style={s.backBtn} onPress={onClose}>
          <Ionicons name="chevron-back" size={24} color={COLORS.blue} />
          <Text style={s.backText}>Back</Text>
        </TouchableOpacity>

        {winner ? (
          <View style={s.centerBlock}>
            <View style={s.winnerGlow}>
              <View style={s.winnerRing}>
                {winner.avatarUrl ? (
                  <View style={s.winnerAvatarClip}>
                    <Image source={{ uri: winner.avatarUrl }} style={s.winnerAvatar} />
                  </View>
                ) : (
                  <View style={[s.winnerAvatarClip, s.avatarFallback]}>
                    <Text style={s.fallbackInitials}>
                      {winner.name
                        .split(' ')
                        .map(p => p[0])
                        .slice(0, 2)
                        .join('')
                        .toUpperCase()}
                    </Text>
                  </View>
                )}
              </View>
            </View>
            <Text style={s.resultTitle}>{`It is ${firstName}'s turn!`}</Text>
            <Text style={s.resultCopy}>
              {winner.name} pays the whole bill — everyone else walks away square.
            </Text>
            <TouchableOpacity
              style={s.actionBtn}
              onPress={() => onSave(winner.id)}
              activeOpacity={0.85}
            >
              <Text style={s.actionBtnText}>Save as expense</Text>
            </TouchableOpacity>
          </View>
        ) : (
          <View style={s.centerBlock}>
            <View style={s.wheelWrap}>
              {/* concentric glow rings */}
              {[240, 190, 145].map((r, i) => {
                const off = (340 - r * 2) / 2
                return (
                  <Svg
                    key={r}
                    width={r * 2}
                    height={r * 2}
                    style={[s.glowRing, { left: off, top: off }]}
                  >
                    <Circle cx={r} cy={r} r={r} fill={COLORS.blue} opacity={0.06 + i * 0.04} />
                  </Svg>
                )
              })}
              <Animated.View
                style={[
                  s.ring,
                  {
                    transform: [
                      {
                        rotate: ringRotation.interpolate({
                          inputRange: [0, 360 * 5 + 360],
                          outputRange: ['0deg', `${360 * 6}deg`],
                        }),
                      },
                    ],
                  },
                ]}
              >
                {slots.map((p, i) => {
                  const angle = (360 / slots.length) * i
                  return (
                    <View
                      key={p.id}
                      style={[
                        s.slot,
                        {
                          transform: [
                            { rotate: `${angle}deg` },
                            { translateY: -RADIUS },
                            { rotate: `${-angle}deg` },
                          ],
                        },
                      ]}
                    >
                      {p.avatarUrl ? (
                        <View style={s.slotAvatarClip}>
                          <Image source={{ uri: p.avatarUrl }} style={s.slotAvatar} />
                        </View>
                      ) : (
                        <View style={[s.slotAvatarClip, s.slotFallback]}>
                          <Text style={s.slotInitials}>
                            {p.name
                              .split(' ')
                              .map(x => x[0])
                              .slice(0, 2)
                              .join('')
                              .toUpperCase()}
                          </Text>
                        </View>
                      )}
                    </View>
                  )
                })}
              </Animated.View>
              {/* pointer */}
              <View style={s.pointer} />
            </View>
            <Text style={s.title}>{'Winner pays\nthe whole bill'}</Text>
            <Text style={s.copy}>One spin decides who squares the whole group.</Text>
            <TouchableOpacity
              style={[s.actionBtn, spinning && { opacity: 0.5 }]}
              onPress={spin}
              disabled={spinning}
              activeOpacity={0.85}
            >
              <Text style={s.actionBtnText}>{spinning ? 'Spinning…' : 'Spin the wheel'}</Text>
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
  wheelWrap: {
    width: 340,
    height: 340,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 24,
  },
  glowRing: {
    position: 'absolute',
  },
  ring: {
    position: 'absolute',
    width: 340,
    height: 340,
    alignItems: 'center',
    justifyContent: 'center',
  },
  slot: {
    position: 'absolute',
  },
  slotAvatarClip: {
    width: 52,
    height: 52,
    borderRadius: 26,
    overflow: 'hidden',
    borderWidth: 2,
    borderColor: '#FFFFFF',
    backgroundColor: '#EAF3FF',
  },
  slotAvatar: {
    width: 52,
    height: 52,
  },
  slotFallback: {
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#CFE0F7',
  },
  slotInitials: {
    fontFamily: 'Nunito_700Bold',
    fontSize: 16,
    color: COLORS.blue,
  },
  pointer: {
    position: 'absolute',
    top: 6,
    width: 10,
    height: 26,
    borderRadius: 5,
    backgroundColor: COLORS.ink,
  },
  title: {
    fontFamily: 'Nunito_700Bold',
    fontSize: 30,
    lineHeight: 38,
    color: COLORS.ink,
    textAlign: 'center',
  },
  copy: {
    fontFamily: 'Nunito_400Regular',
    fontSize: 15,
    lineHeight: 21,
    color: COLORS.gray,
    textAlign: 'center',
    marginTop: 8,
  },
  winnerGlow: {
    width: 220,
    height: 220,
    borderRadius: 110,
    backgroundColor: '#EAF3FF',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 18,
  },
  winnerRing: {
    width: 172,
    height: 172,
    borderRadius: 86,
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  winnerAvatarClip: {
    width: 152,
    height: 152,
    borderRadius: 76,
    overflow: 'hidden',
  },
  winnerAvatar: {
    width: 152,
    height: 152,
  },
  avatarFallback: {
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#CFE0F7',
  },
  fallbackInitials: {
    fontFamily: 'Nunito_700Bold',
    fontSize: 44,
    color: COLORS.blue,
  },
  resultTitle: {
    fontFamily: 'Nunito_700Bold',
    fontSize: 30,
    lineHeight: 38,
    color: COLORS.ink,
    textAlign: 'center',
  },
  resultCopy: {
    fontFamily: 'Nunito_400Regular',
    fontSize: 15,
    lineHeight: 21,
    color: COLORS.gray,
    textAlign: 'center',
    marginTop: 8,
  },
  actionBtn: {
    backgroundColor: COLORS.ink,
    borderRadius: 16,
    height: 50,
    paddingHorizontal: 28,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 22,
  },
  actionBtnText: {
    fontFamily: 'Nunito_700Bold',
    fontSize: 16,
    color: '#FFFFFF',
  },
})
