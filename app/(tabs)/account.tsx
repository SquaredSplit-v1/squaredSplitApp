import { Ionicons } from '@expo/vector-icons'
import * as Haptics from 'expo-haptics'
import * as ImagePicker from 'expo-image-picker'
import { useRouter } from 'expo-router'
import React, { useEffect, useState } from 'react'
import {
  ActivityIndicator,
  Alert,
  Image,
  Linking,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import Toast from 'react-native-toast-message'

import {
  ContactSheet,
  PermissionLedgerSheet,
  ProSheet,
  QrScannerSheet,
} from '@/components/account/AccountSheets'
import { rateAppUrl } from '@/lib/constants'
import { getProfile, saveProfile, uploadAvatar } from '@/lib/supabase/profile'
import { useAuthStore } from '@/store/authStore'

// Palette sampled from the Figma "Account" frames (nodes 3:52733 / 3:53793).
const COLORS = {
  ink: '#141414',
  gray: '#6B6B6B',
  blue: '#3273CD',
  red: '#F06767',
  bannerGreen: '#D7E4A5',
  screenBg: '#F3F4F5',
}

/**
 * Account tab — mirrors Figma frame 3:52733: header, "Account" title,
 * compact profile row (photo + name/email + Edit), Pro banner, then the
 * icon menu list. Field-level editing (name, email, phone, password,
 * timezone, currency, language, blocklist, deactivate) lives in
 * /account-settings.
 */
export default function AccountScreen() {
  const insets = useSafeAreaInsets()
  const router = useRouter()
  const user = useAuthStore(s => s.user)
  const logout = useAuthStore(s => s.logout)

  const [displayName, setDisplayName] = useState('')
  const [avatarUri, setAvatarUri] = useState<string | null>(null)
  const [isSaving, setIsSaving] = useState(false)

  // v0.3 sheets retained from the previous design
  const [showLedger, setShowLedger] = useState(false)
  const [showPro, setShowPro] = useState(false)
  const [showScanner, setShowScanner] = useState(false)
  const [showContact, setShowContact] = useState(false)

  useEffect(() => {
    if (!user?.id) return
    void getProfile(user.id).then(profile => {
      if (!profile) return
      if (profile.full_name) setDisplayName(profile.full_name)
      if (profile.avatar_url) setAvatarUri(profile.avatar_url)
    })
  }, [user?.id])

  // ── Avatar (camera badge on the profile row) ─────────────────────────────

  const handleAvatarPress = () => {
    Alert.alert('Change Photo', 'Choose how to update your avatar', [
      { text: 'Take Photo', onPress: launchCamera },
      { text: 'Choose from Library', onPress: launchLibrary },
      { text: 'Cancel', style: 'cancel' },
    ])
  }

  const launchLibrary = async () => {
    const { status } = await ImagePicker.requestMediaLibraryPermissionsAsync()
    if (status !== 'granted') {
      Alert.alert('Permission required', 'Please allow access to your photo library.')
      return
    }
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      allowsEditing: true,
      aspect: [1, 1],
      quality: 0.8,
    })
    if (!result.canceled && result.assets[0]) {
      await handleAvatarUpdate(result.assets[0].uri)
    }
  }

  const launchCamera = async () => {
    const { status } = await ImagePicker.requestCameraPermissionsAsync()
    if (status !== 'granted') {
      Alert.alert('Permission required', 'Please allow camera access.')
      return
    }
    const result = await ImagePicker.launchCameraAsync({
      allowsEditing: true,
      aspect: [1, 1],
      quality: 0.8,
    })
    if (!result.canceled && result.assets[0]) {
      await handleAvatarUpdate(result.assets[0].uri)
    }
  }

  const handleAvatarUpdate = async (uri: string) => {
    if (!user) return
    setIsSaving(true)
    setAvatarUri(uri)

    const uploadedUrl = await uploadAvatar(user.id, uri)
    if (!uploadedUrl) {
      Toast.show({ type: 'error', text1: 'Upload failed', text2: 'Could not update photo.' })
      const profile = await getProfile(user.id)
      setAvatarUri(profile?.avatar_url ?? null)
      setIsSaving(false)
      return
    }

    const { success, error } = await saveProfile(user.id, { avatar_url: uploadedUrl })
    if (!success) {
      Toast.show({ type: 'error', text1: 'Save failed', text2: error })
      const profile = await getProfile(user.id)
      setAvatarUri(profile?.avatar_url ?? null)
    } else {
      setAvatarUri(uploadedUrl)
      Toast.show({ type: 'success', text1: 'Photo updated' })
      await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success)
    }
    setIsSaving(false)
  }

  // ── Menu actions ─────────────────────────────────────────────────────────

  const handleRateApp = async () => {
    try {
      await Linking.openURL(rateAppUrl())
    } catch {
      Toast.show({ type: 'error', text1: 'Could not open the store' })
    }
  }

  const handleLogout = () => {
    Alert.alert('Sign out', 'Are you sure you want to sign out?', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Sign out',
        style: 'destructive',
        onPress: async () => {
          await logout()
          router.replace('/(auth)/login')
        },
      },
    ])
  }

  // ── Render ────────────────────────────────────────────────────────────────

  const initials = (displayName || 'U')
    .split(' ')
    .map(p => p[0])
    .slice(0, 2)
    .join('')
    .toUpperCase()

  const menu = [
    {
      icon: 'shield-checkmark' as const,
      label: 'Permission ledger',
      onPress: () => setShowLedger(true),
    },
    { icon: 'qr-code-outline' as const, label: 'Scan code', onPress: () => setShowScanner(true) },
    { icon: 'ticket' as const, label: 'SquaredSplit Pro', onPress: () => setShowPro(true) },
    { icon: 'thumbs-up' as const, label: 'Rate SquaredSplit', onPress: handleRateApp },
    { icon: 'call' as const, label: 'Contact us', onPress: () => setShowContact(true) },
  ]

  return (
    <View style={[styles.screen, { paddingTop: insets.top }]}>
      <ScrollView
        contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + 110 }]}
        showsVerticalScrollIndicator={false}
        alwaysBounceVertical={false}
      >
        {/* ── Header: bell + search ── */}
        <View style={styles.header}>
          <TouchableOpacity
            style={styles.headerIcon}
            onPress={() => router.push('/notifications')}
            accessibilityRole="button"
            accessibilityLabel="Notifications"
          >
            <View>
              <Ionicons name="notifications-outline" size={26} color={COLORS.ink} />
              <View style={styles.bellDot} />
            </View>
          </TouchableOpacity>
          <TouchableOpacity
            style={styles.headerIcon}
            accessibilityRole="button"
            accessibilityLabel="Search"
          >
            <Ionicons name="search" size={26} color={COLORS.ink} />
          </TouchableOpacity>
        </View>

        {/* ── Title ── */}
        <Text style={styles.title}>Account</Text>

        {/* ── Profile row ── */}
        <View style={styles.profileRow}>
          <TouchableOpacity
            onPress={handleAvatarPress}
            accessibilityRole="button"
            accessibilityLabel="Change profile photo"
            style={styles.avatarWrap}
          >
            {isSaving ? (
              <View style={[styles.avatar, styles.avatarLoading]}>
                <ActivityIndicator color={COLORS.gray} />
              </View>
            ) : avatarUri ? (
              <Image source={{ uri: avatarUri }} style={styles.avatar} />
            ) : (
              <View style={[styles.avatar, styles.avatarFallback]}>
                <Text style={styles.avatarInitials}>{initials}</Text>
              </View>
            )}
            <View style={styles.cameraBadge}>
              <Ionicons name="camera" size={12} color={COLORS.ink} />
            </View>
          </TouchableOpacity>

          <View style={styles.profileMeta}>
            <Text style={styles.profileName} numberOfLines={1}>
              {displayName || '—'}
            </Text>
            <Text style={styles.profileEmail} numberOfLines={1}>
              {user?.email || 'Add your email in settings'}
            </Text>
          </View>

          <TouchableOpacity onPress={() => router.push('/account-settings')}>
            <Text style={styles.editLink}>Edit</Text>
          </TouchableOpacity>
        </View>

        {/* ── Pro banner ── */}
        <View style={styles.proBanner}>
          <View style={styles.proTop}>
            <View style={styles.proLogo}>
              <Text style={styles.proLogoLine1}>Squared</Text>
              <Text style={styles.proLogoLine2}>Sp∕it</Text>
            </View>
            <Text style={styles.proCopy}>Advanced agreements, exports & priority nudges</Text>
          </View>
          <TouchableOpacity
            style={styles.proCta}
            activeOpacity={0.85}
            onPress={() => setShowPro(true)}
          >
            <Text style={styles.proCtaText}>Do more with SquaredSplit Pro</Text>
          </TouchableOpacity>
        </View>

        {/* ── Menu list ── */}
        <View style={styles.menu}>
          {menu.map(item => (
            <TouchableOpacity
              key={item.label}
              style={styles.menuRow}
              onPress={item.onPress}
              activeOpacity={0.6}
            >
              <View style={styles.menuIconWrap}>
                <Ionicons name={item.icon} size={22} color={COLORS.ink} />
              </View>
              <Text style={styles.menuLabel}>{item.label}</Text>
              <Ionicons name="chevron-forward" size={20} color={COLORS.ink} />
            </TouchableOpacity>
          ))}
          <TouchableOpacity style={styles.menuRow} onPress={handleLogout} activeOpacity={0.6}>
            <View style={styles.menuIconWrap}>
              <Ionicons name="log-out-outline" size={22} color={COLORS.red} />
            </View>
            <Text style={[styles.menuLabel, { color: COLORS.red }]}>Logout</Text>
            <Ionicons name="chevron-forward" size={20} color={COLORS.ink} />
          </TouchableOpacity>
        </View>
      </ScrollView>

      {/* ── Sheets (flows unchanged from v0.3) ── */}
      <PermissionLedgerSheet visible={showLedger} onClose={() => setShowLedger(false)} />
      <ProSheet visible={showPro} onClose={() => setShowPro(false)} />
      <QrScannerSheet visible={showScanner} onClose={() => setShowScanner(false)} />
      <ContactSheet visible={showContact} onClose={() => setShowContact(false)} />
    </View>
  )
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: COLORS.screenBg,
  },
  content: {
    paddingHorizontal: 24,
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 8,
  },
  headerIcon: {
    width: 44,
    height: 44,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  bellDot: {
    position: 'absolute',
    top: 3,
    right: 7,
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: '#F06767',
  },
  title: {
    fontFamily: 'Nunito_800ExtraBold',
    fontSize: 34,
    lineHeight: 46,
    color: COLORS.ink,
    marginTop: 16,
  },
  profileRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 20,
  },
  avatarWrap: {
    width: 62,
    height: 62,
  },
  avatar: {
    width: 56,
    height: 56,
    borderRadius: 28,
  },
  avatarLoading: {
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#E5E7EB',
  },
  avatarFallback: {
    backgroundColor: '#E91E63',
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarInitials: {
    fontFamily: 'Nunito_700Bold',
    fontSize: 19,
    color: '#FFFFFF',
  },
  cameraBadge: {
    position: 'absolute',
    right: 0,
    bottom: 1,
    width: 23,
    height: 23,
    borderRadius: 12,
    backgroundColor: '#EAF3FF',
    borderWidth: 1.5,
    borderColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  profileMeta: {
    flex: 1,
    marginLeft: 14,
    marginRight: 8,
  },
  profileName: {
    fontFamily: 'Nunito_700Bold',
    fontSize: 21,
    lineHeight: 28,
    color: COLORS.ink,
  },
  profileEmail: {
    fontFamily: 'Nunito_400Regular',
    fontSize: 14,
    color: COLORS.gray,
    marginTop: 1,
  },
  editLink: {
    fontFamily: 'Nunito_700Bold',
    fontSize: 17,
    color: COLORS.blue,
  },
  proBanner: {
    backgroundColor: COLORS.bannerGreen,
    borderRadius: 22,
    paddingHorizontal: 18,
    paddingTop: 20,
    paddingBottom: 18,
    marginTop: 28,
  },
  proTop: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  proLogo: {
    marginRight: 16,
  },
  proLogoLine1: {
    fontFamily: 'Nunito_800ExtraBold',
    fontSize: 26,
    lineHeight: 29,
    color: COLORS.ink,
    letterSpacing: -0.5,
  },
  proLogoLine2: {
    fontFamily: 'Nunito_800ExtraBold',
    fontSize: 35,
    lineHeight: 37,
    color: COLORS.ink,
    letterSpacing: -0.5,
  },
  proCopy: {
    flex: 1,
    fontFamily: 'Nunito_400Regular',
    fontSize: 15,
    lineHeight: 21,
    color: '#43492B',
  },
  proCta: {
    backgroundColor: COLORS.ink,
    borderRadius: 16,
    height: 52,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 14,
  },
  proCtaText: {
    fontFamily: 'Nunito_700Bold',
    fontSize: 17,
    color: '#FFFFFF',
  },
  menu: {
    marginTop: 12,
  },
  menuRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 15,
  },
  menuIconWrap: {
    width: 30,
    alignItems: 'center',
  },
  menuLabel: {
    flex: 1,
    fontFamily: 'Nunito_700Bold',
    fontSize: 18,
    color: COLORS.ink,
    marginLeft: 14,
  },
})
