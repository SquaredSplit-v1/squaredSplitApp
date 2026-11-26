import { Ionicons } from '@expo/vector-icons'
import { useRouter } from 'expo-router'
import React, { useEffect, useState } from 'react'
import {
  ActivityIndicator,
  Alert,
  Modal,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import Toast from 'react-native-toast-message'

import { BlocklistSheet, OptionPickerSheet } from '@/components/account/AccountSheets'
import { isValidEmail, updateEmailAddress } from '@/lib/auth'
import { LANGUAGES, TIME_ZONES, detectedTimezone } from '@/lib/constants'
import { deactivateAccount, updateLanguage, updateTimezone } from '@/lib/supabase/account'
import { supabase } from '@/lib/supabase/client'
import { getProfile, saveProfile } from '@/lib/supabase/profile'
import { useAuthStore } from '@/store/authStore'
import { useCurrencyStore } from '@/store/currencyStore'

// Palette sampled from the Figma "Account Settings" frame (node 3:53793)
// and the Edit dialogs (3:54436 / 3:54554 / 3:54680 / 3:54809).
const COLORS = {
  ink: '#141414',
  gray: '#6B6B6B',
  blue: '#3273CD',
  blueDark: '#1F4E8C',
  cancelBg: '#CFE0F7',
  fieldYellow: '#F5F2B8',
  selectBg: '#EAF3FF',
  selectBorder: '#A9C8F0',
  screenBg: '#F3F4F5',
}

const PASSWORD_DOTS = '************'

function formatPhone(raw?: string | null): string {
  if (!raw) return '—'
  const withPlus = raw.startsWith('+') ? raw : `+${raw}`
  if (withPlus.startsWith('+91') && withPlus.length === 13) {
    const n = withPlus.slice(3)
    return `+91 ${n.slice(0, 5)} ${n.slice(5)}`
  }
  return withPlus
}

/**
 * Account Settings — mirrors Figma frame 3:53793. Field rows (name, email,
 * phone, password) each open the Figma edit dialog; preferences are inline
 * blue selects; a blue "Save changes" button commits them; "Advanced
 * settings" holds blocklist / logout-all-devices / close account.
 */
export default function AccountSettingsScreen() {
  const insets = useSafeAreaInsets()
  const router = useRouter()
  const user = useAuthStore(s => s.user)
  const logout = useAuthStore(s => s.logout)
  const { current, supported, setCurrency } = useCurrencyStore()

  const [fullName, setFullName] = useState('')
  const [currency, setCurrencyCode] = useState<string>(current.code)
  const [language, setLanguage] = useState('en')
  const [timezone, setTimezone] = useState(detectedTimezone() ?? 'Asia/Kolkata')
  const [isSaving, setIsSaving] = useState(false)

  // dialogs
  const [nameDialog, setNameDialog] = useState(false)
  const [nameDraft, setNameDraft] = useState('')
  const [emailDialog, setEmailDialog] = useState(false)
  const [emailDraft, setEmailDraft] = useState('')
  const [emailPassword, setEmailPassword] = useState('')
  const [phoneDialog, setPhoneDialog] = useState(false)
  const [phoneDraft, setPhoneDraft] = useState('')
  const [passwordDialog, setPasswordDialog] = useState(false)
  const [currentPassword, setCurrentPassword] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [showNewPassword, setShowNewPassword] = useState(false)
  const [dialogBusy, setDialogBusy] = useState(false)

  // sheets
  const [showBlocklist, setShowBlocklist] = useState(false)
  const [showCurrencySheet, setShowCurrencySheet] = useState(false)
  const [showLanguageSheet, setShowLanguageSheet] = useState(false)
  const [showTimezoneSheet, setShowTimezoneSheet] = useState(false)

  useEffect(() => {
    if (!user?.id) return
    void getProfile(user.id).then(profile => {
      if (!profile) return
      if (profile.full_name) setFullName(profile.full_name)
      const lang = (profile as { language?: string | null }).language
      const tz = (profile as { timezone?: string | null }).timezone
      if (lang) setLanguage(lang)
      if (tz) setTimezone(tz)
    })
  }, [user?.id])

  // ── Name ─────────────────────────────────────────────────────────────────

  const openNameDialog = () => {
    setNameDraft(fullName)
    setNameDialog(true)
  }

  const saveName = async () => {
    if (!user || !nameDraft.trim()) return
    setDialogBusy(true)
    const { success, error } = await saveProfile(user.id, { full_name: nameDraft.trim() })
    setDialogBusy(false)
    if (!success) {
      Toast.show({ type: 'error', text1: 'Save failed', text2: error })
      return
    }
    const profile = await getProfile(user.id)
    if (profile?.full_name) setFullName(profile.full_name)
    Toast.show({ type: 'success', text1: 'Name updated' })
    setNameDialog(false)
  }

  // ── Email ────────────────────────────────────────────────────────────────

  const openEmailDialog = () => {
    setEmailDraft(user?.email ?? '')
    setEmailPassword('')
    setEmailDialog(true)
  }

  const saveEmail = async () => {
    if (!isValidEmail(emailDraft)) {
      Toast.show({ type: 'error', text1: 'Enter a valid email address' })
      return
    }
    if (emailDraft.trim() === (user?.email ?? '') && !emailPassword) {
      setEmailDialog(false)
      return
    }
    setDialogBusy(true)
    const { success, error } = await updateEmailAddress(emailDraft.trim())
    if (success && emailPassword) {
      // Optional: also set/refresh the account password while the dialog is open.
      const { error: pwError } = await supabase.auth.updateUser({ password: emailPassword })
      if (pwError) {
        setDialogBusy(false)
        Toast.show({
          type: 'error',
          text1: 'Email updated, password failed',
          text2: pwError.message,
        })
        return
      }
    }
    setDialogBusy(false)
    if (!success) {
      Toast.show({ type: 'error', text1: 'Could not update email', text2: error })
      return
    }
    Toast.show({ type: 'success', text1: 'Email updated' })
    setEmailDialog(false)
  }

  // ── Phone (display only — change needs SMS re-verification) ─────────────

  const savePhone = () => {
    setPhoneDialog(false)
    Alert.alert(
      'Verification required',
      'Changing your phone number requires SMS re-verification. This flow is not wired up yet — contact support@squaredsplit.app to update your number.'
    )
  }

  // ── Password ─────────────────────────────────────────────────────────────

  const savePassword = async () => {
    if (newPassword.length < 8) {
      Toast.show({ type: 'error', text1: 'Password must be at least 8 characters' })
      return
    }
    if (newPassword !== confirmPassword) {
      Toast.show({ type: 'error', text1: 'Passwords do not match' })
      return
    }
    setDialogBusy(true)
    const { error } = await supabase.auth.updateUser({ password: newPassword })
    setDialogBusy(false)
    if (error) {
      Toast.show({ type: 'error', text1: 'Could not update password', text2: error.message })
      return
    }
    Toast.show({ type: 'success', text1: 'Password updated' })
    setCurrentPassword('')
    setNewPassword('')
    setConfirmPassword('')
    setPasswordDialog(false)
  }

  // ── Preferences + advanced ───────────────────────────────────────────────

  const saveChanges = async () => {
    if (!user) return
    setIsSaving(true)
    const [langOk, tzOk, currErr] = await Promise.all([
      updateLanguage(user.id, language),
      updateTimezone(user.id, timezone),
      setCurrency(user.id, currency).then(r => r.error),
    ])
    setIsSaving(false)
    if (!langOk || !tzOk || currErr) {
      Toast.show({ type: 'error', text1: 'Some changes could not be saved' })
      return
    }
    Toast.show({ type: 'success', text1: 'Changes saved' })
  }

  const logoutAllDevices = () => {
    Alert.alert(
      'Logout',
      'Are you sure you want to logout from SquaredSplit on all of your devices?',
      [
        { text: 'Yes', style: 'destructive', onPress: () => void handleLogoutAll() },
        { text: 'Cancel', style: 'cancel' },
      ]
    )
  }

  const handleLogoutAll = async () => {
    // Revoke every refresh token, then mirror the local logout flow.
    await supabase.auth.signOut({ scope: 'global' })
    await logout()
    router.replace('/(auth)/login')
  }

  const closeAccount = () => {
    Alert.alert(
      'Deactivate your account',
      'Your profile stops appearing in searches, contacts and QR scans. Splits and history are kept. Reactivation is via support (support@squaredsplit.app).',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Deactivate',
          style: 'destructive',
          onPress: async () => {
            if (!user) return
            setIsSaving(true)
            const { success, error } = await deactivateAccount(user.id)
            setIsSaving(false)
            if (!success) {
              Toast.show({ type: 'error', text1: 'Could not deactivate', text2: error })
              return
            }
            Toast.show({ type: 'success', text1: 'Account deactivated' })
            await logout()
            router.replace('/(auth)/login')
          },
        },
      ]
    )
  }

  // ── Dialog shell (Figma edit-dialog style) ───────────────────────────────

  type DialogField = {
    label: string
    value: string
    onChange: (t: string) => void
    secure?: boolean
    eye?: boolean
    eyeOn?: boolean
    onEye?: () => void
    keyboardType?: 'default' | 'email-address' | 'phone-pad'
  }

  const EditDialog = ({
    title,
    fields,
    saveLabel,
    onSave,
    onClose,
  }: {
    title: string
    fields: DialogField[]
    saveLabel: string
    onSave: () => void
    onClose: () => void
  }) => (
    <Modal transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.dialogOverlay}>
        <View style={styles.dialogCard}>
          <Text style={styles.dialogTitle}>{title}</Text>
          {fields.map(f => (
            <View key={f.label} style={styles.dialogField}>
              <Text style={styles.dialogFieldLabel}>{f.label}</Text>
              <View style={styles.dialogInputWrap}>
                <TextInput
                  style={styles.dialogInput}
                  value={f.value}
                  onChangeText={f.onChange}
                  secureTextEntry={f.secure && !(f.eye && f.eyeOn)}
                  keyboardType={f.keyboardType}
                  autoCapitalize="none"
                  autoCorrect={false}
                  accessibilityLabel={f.label}
                />
                {f.eye && (
                  <TouchableOpacity
                    style={styles.eyeBtn}
                    onPress={f.onEye}
                    accessibilityRole="button"
                    accessibilityLabel="Toggle visibility"
                  >
                    <Ionicons name={f.eyeOn ? 'eye' : 'eye-off'} size={20} color={COLORS.ink} />
                  </TouchableOpacity>
                )}
              </View>
            </View>
          ))}
          <View style={styles.dialogBtnRow}>
            <TouchableOpacity style={[styles.dialogBtn, styles.dialogBtnCancel]} onPress={onClose}>
              <Text style={[styles.dialogBtnText, { color: COLORS.blueDark }]}>Cancel</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.dialogBtn, styles.dialogBtnSave]}
              onPress={onSave}
              disabled={dialogBusy}
            >
              {dialogBusy ? (
                <ActivityIndicator size="small" color="#FFFFFF" />
              ) : (
                <Text style={styles.dialogBtnText}>{saveLabel}</Text>
              )}
            </TouchableOpacity>
          </View>
        </View>
      </View>
    </Modal>
  )

  return (
    <View style={[styles.screen, { paddingTop: insets.top }]}>
      {/* ── Header ── */}
      <View style={styles.header}>
        <TouchableOpacity style={styles.backBtn} onPress={() => router.back()}>
          <Ionicons name="chevron-back" size={24} color={COLORS.blue} />
          <Text style={styles.backText}>Back</Text>
        </TouchableOpacity>
        <Text style={styles.headerTitle}>Account Settings</Text>
        <View style={{ width: 70 }} />
      </View>

      <ScrollView
        contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + 60 }]}
        showsVerticalScrollIndicator={false}
      >
        {/* ── Field rows ── */}
        <SettingRow label="Full Name" value={fullName || '—'} onEdit={openNameDialog} />
        <SettingRow label="Email address" value={user?.email ?? '—'} onEdit={openEmailDialog} />
        <SettingRow
          label="Phone number"
          value={formatPhone(user?.phone)}
          onEdit={() => {
            setPhoneDraft(user?.phone?.replace(/^\+/, '') ?? '')
            setPhoneDialog(true)
          }}
        />
        <SettingRow
          label="Password"
          value={PASSWORD_DOTS}
          onEdit={() => {
            setCurrentPassword('')
            setNewPassword('')
            setConfirmPassword('')
            setPasswordDialog(true)
          }}
        />

        {/* ── Preference selects ── */}
        <Text style={styles.selectLabel}>Time zone</Text>
        <SelectButton
          label={TIME_ZONES.find(t => t.id === timezone)?.label ?? timezone}
          onPress={() => setShowTimezoneSheet(true)}
        />

        <Text style={styles.selectLabel}>Default currency</Text>
        <SelectButton label={currency} onPress={() => setShowCurrencySheet(true)} />

        <Text style={styles.selectLabel}>Language (for emails and notifications)</Text>
        <SelectButton
          label={LANGUAGES.find(l => l.code === language)?.label ?? 'English'}
          onPress={() => setShowLanguageSheet(true)}
        />

        <TouchableOpacity
          style={[styles.saveBtn, isSaving && styles.saveBtnDisabled]}
          onPress={saveChanges}
          disabled={isSaving}
        >
          {isSaving ? (
            <ActivityIndicator color="#FFFFFF" />
          ) : (
            <Text style={styles.saveBtnText}>Save changes</Text>
          )}
        </TouchableOpacity>

        {/* ── Advanced settings ── */}
        <View style={styles.divider} />
        <Text style={styles.advancedTitle}>Advanced settings</Text>

        <View style={styles.advRow}>
          <Text style={styles.advLabel}>Manage your blocklist</Text>
          <TouchableOpacity onPress={() => setShowBlocklist(true)}>
            <Text style={styles.advAction}>Manage</Text>
          </TouchableOpacity>
        </View>
        <View style={styles.advRow}>
          <Text style={styles.advLabel}>Logout on all devices</Text>
          <TouchableOpacity onPress={logoutAllDevices}>
            <Text style={styles.advAction}>Logout</Text>
          </TouchableOpacity>
        </View>
        <View style={styles.advRow}>
          <Text style={styles.advLabel}>Close your account</Text>
          <TouchableOpacity onPress={closeAccount}>
            <Text style={styles.advAction}>Manage</Text>
          </TouchableOpacity>
        </View>
      </ScrollView>

      {/* ── Edit dialogs ── */}
      {nameDialog && (
        <EditDialog
          title="Edit name"
          fields={[
            {
              label: 'Full Name',
              value: nameDraft,
              onChange: setNameDraft,
              keyboardType: 'default',
            },
          ]}
          saveLabel="Save"
          onSave={() => void saveName()}
          onClose={() => setNameDialog(false)}
        />
      )}
      {emailDialog && (
        <EditDialog
          title="Edit email address"
          fields={[
            {
              label: 'New email address',
              value: emailDraft,
              onChange: setEmailDraft,
              keyboardType: 'email-address',
            },
            { label: 'Password', value: emailPassword, onChange: setEmailPassword, secure: true },
          ]}
          saveLabel="Add"
          onSave={() => void saveEmail()}
          onClose={() => setEmailDialog(false)}
        />
      )}
      {phoneDialog && (
        <EditDialog
          title="Edit phone number"
          fields={[
            {
              label: `Area code (+${(user?.phone ?? '').startsWith('91') || formatPhone(user?.phone).startsWith('+91') ? '91' : '1'})`,
              value: '🇮🇳 +91',
              onChange: () => {},
            },
            {
              label: 'Number',
              value: phoneDraft,
              onChange: setPhoneDraft,
              keyboardType: 'phone-pad',
            },
          ]}
          saveLabel="Add"
          onSave={savePhone}
          onClose={() => setPhoneDialog(false)}
        />
      )}
      {passwordDialog && (
        <EditDialog
          title="Edit password"
          fields={[
            {
              label: 'Your current password',
              value: currentPassword,
              onChange: setCurrentPassword,
              secure: true,
            },
            {
              label: 'Create a new password',
              value: newPassword,
              onChange: setNewPassword,
              secure: true,
              eye: true,
              eyeOn: showNewPassword,
              onEye: () => setShowNewPassword(v => !v),
            },
            {
              label: 'Confirm new password',
              value: confirmPassword,
              onChange: setConfirmPassword,
              secure: true,
            },
          ]}
          saveLabel="Save"
          onSave={() => void savePassword()}
          onClose={() => setPasswordDialog(false)}
        />
      )}

      {/* ── Sheets ── */}
      <BlocklistSheet visible={showBlocklist} onClose={() => setShowBlocklist(false)} />
      <OptionPickerSheet
        visible={showCurrencySheet}
        title="Select currency"
        options={supported.map(c => ({ id: c.code, label: `${c.symbol} ${c.code} — ${c.name}` }))}
        selectedId={currency}
        onSelect={id => {
          setCurrencyCode(id)
          setShowCurrencySheet(false)
        }}
        onClose={() => setShowCurrencySheet(false)}
      />
      <OptionPickerSheet
        visible={showLanguageSheet}
        title="Select language"
        options={LANGUAGES.map(l => ({ id: l.code, label: `${l.native} — ${l.label}` }))}
        selectedId={language}
        onSelect={id => {
          setLanguage(id)
          setShowLanguageSheet(false)
        }}
        onClose={() => setShowLanguageSheet(false)}
      />
      <OptionPickerSheet
        visible={showTimezoneSheet}
        title="Time zone"
        options={TIME_ZONES}
        selectedId={timezone}
        onSelect={id => {
          setTimezone(id)
          setShowTimezoneSheet(false)
        }}
        onClose={() => setShowTimezoneSheet(false)}
      />
    </View>
  )
}

function SettingRow({
  label,
  value,
  onEdit,
}: {
  label: string
  value: string
  onEdit: () => void
}) {
  return (
    <View style={styles.row}>
      <View style={{ flex: 1 }}>
        <Text style={styles.rowLabel}>{label}</Text>
        <Text style={styles.rowValue} numberOfLines={1}>
          {value}
        </Text>
      </View>
      <TouchableOpacity onPress={onEdit}>
        <Text style={styles.rowEdit}>Edit</Text>
      </TouchableOpacity>
    </View>
  )
}

function SelectButton({ label, onPress }: { label: string; onPress: () => void }) {
  return (
    <TouchableOpacity style={styles.selectBtn} onPress={onPress} activeOpacity={0.7}>
      <Text style={styles.selectText} numberOfLines={1}>
        {label}
      </Text>
      <Ionicons name="chevron-down" size={20} color={COLORS.blue} />
    </TouchableOpacity>
  )
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: COLORS.screenBg,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    marginTop: 8,
    height: 48,
  },
  backBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    width: 70,
  },
  backText: {
    fontFamily: 'Nunito_700Bold',
    fontSize: 18,
    color: COLORS.blue,
    marginLeft: 2,
  },
  headerTitle: {
    fontFamily: 'Nunito_700Bold',
    fontSize: 20,
    color: COLORS.ink,
  },
  content: {
    paddingHorizontal: 24,
    paddingTop: 18,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 22,
  },
  rowLabel: {
    fontFamily: 'Nunito_400Regular',
    fontSize: 16,
    lineHeight: 22,
    color: COLORS.gray,
  },
  rowValue: {
    fontFamily: 'Nunito_600SemiBold',
    fontSize: 19,
    lineHeight: 26,
    color: COLORS.ink,
    marginTop: 2,
  },
  rowEdit: {
    fontFamily: 'Nunito_700Bold',
    fontSize: 18,
    color: COLORS.blue,
    paddingLeft: 12,
  },
  selectLabel: {
    fontFamily: 'Nunito_400Regular',
    fontSize: 16,
    lineHeight: 22,
    color: COLORS.gray,
    marginTop: 10,
    marginBottom: 8,
  },
  selectBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: COLORS.selectBg,
    borderWidth: 1.5,
    borderColor: COLORS.selectBorder,
    borderRadius: 14,
    height: 54,
    paddingHorizontal: 16,
    marginBottom: 6,
  },
  selectText: {
    fontFamily: 'Nunito_600SemiBold',
    fontSize: 18,
    color: COLORS.blue,
    flex: 1,
    marginRight: 8,
  },
  saveBtn: {
    backgroundColor: COLORS.blue,
    borderRadius: 16,
    height: 56,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 24,
  },
  saveBtnDisabled: {
    opacity: 0.6,
  },
  saveBtnText: {
    fontFamily: 'Nunito_700Bold',
    fontSize: 18,
    color: '#FFFFFF',
  },
  divider: {
    height: 1,
    backgroundColor: '#DADADA',
    marginTop: 40,
    marginBottom: 28,
  },
  advancedTitle: {
    fontFamily: 'Nunito_800ExtraBold',
    fontSize: 27,
    color: COLORS.ink,
    marginBottom: 18,
  },
  advRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 12,
  },
  advLabel: {
    fontFamily: 'Nunito_600SemiBold',
    fontSize: 18,
    color: COLORS.ink,
  },
  advAction: {
    fontFamily: 'Nunito_700Bold',
    fontSize: 18,
    color: COLORS.blue,
  },
  dialogOverlay: {
    flex: 1,
    backgroundColor: 'rgba(20,20,20,0.35)',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 24,
  },
  dialogCard: {
    width: '100%',
    maxWidth: 420,
    backgroundColor: '#FFFFFF',
    borderRadius: 20,
    paddingHorizontal: 20,
    paddingTop: 22,
    paddingBottom: 20,
  },
  dialogTitle: {
    fontFamily: 'Nunito_700Bold',
    fontSize: 20,
    color: COLORS.ink,
    textAlign: 'center',
    marginBottom: 16,
  },
  dialogField: {
    marginBottom: 12,
  },
  dialogFieldLabel: {
    fontFamily: 'Nunito_400Regular',
    fontSize: 14,
    color: COLORS.ink,
    marginBottom: 6,
  },
  dialogInputWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: COLORS.fieldYellow,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#E8E4A0',
  },
  dialogInput: {
    flex: 1,
    fontFamily: 'Nunito_600SemiBold',
    fontSize: 16,
    color: COLORS.ink,
    paddingHorizontal: 14,
    height: 46,
  },
  eyeBtn: {
    paddingHorizontal: 12,
  },
  dialogBtnRow: {
    flexDirection: 'row',
    justifyContent: 'center',
    gap: 14,
    marginTop: 10,
  },
  dialogBtn: {
    flex: 1,
    height: 46,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dialogBtnCancel: {
    backgroundColor: COLORS.cancelBg,
  },
  dialogBtnSave: {
    backgroundColor: COLORS.blue,
  },
  dialogBtnText: {
    fontFamily: 'Nunito_700Bold',
    fontSize: 16,
    color: '#FFFFFF',
  },
})
