import {
  useFonts,
  Nunito_300Light,
  Nunito_400Regular,
  Nunito_500Medium,
  Nunito_600SemiBold,
  Nunito_700Bold,
  Nunito_800ExtraBold,
} from '@expo-google-fonts/nunito'
import { SplashScreen, Stack, useRouter } from 'expo-router'
import { useEffect, useRef, useState } from 'react'
import { View } from 'react-native'
import { GestureHandlerRootView } from 'react-native-gesture-handler'
import { SafeAreaProvider } from 'react-native-safe-area-context'
import Toast from 'react-native-toast-message'

import AnimatedSplash from '@/components/AnimatedSplash'
import { ErrorBoundary } from '@/components/ErrorBoundary'
import { useAppUpdates } from '@/hooks/useAppUpdates'
import { useGlobalErrorHandler } from '@/hooks/useGlobalErrorHandler'
import { usePushNotifications } from '@/hooks/usePushNotifications'
import { useAuthStore } from '@/store/authStore'
import { usePendingInviteStore } from '@/store/pendingInviteStore'

SplashScreen.preventAutoHideAsync()

export default function RootLayout() {
  useAppUpdates()
  useGlobalErrorHandler()

  const { session, hasOnboarded, isLoading, initialize, user } = useAuthStore()
  const pendingInviteToken = usePendingInviteStore(s => s.token)
  const setPendingInviteToken = usePendingInviteStore(s => s.setToken)
  const router = useRouter()
  const unsubRef = useRef<(() => void) | null>(null)
  // Brand splash animation plays once per cold start, over the first screen.
  const [splashDone, setSplashDone] = useState(false)

  // Brand typeface — the app was styled with Nunito families but they were
  // never actually loaded, so text silently fell back to the system font.
  const [fontsLoaded] = useFonts({
    Nunito_300Light,
    Nunito_400Regular,
    Nunito_500Medium,
    Nunito_600SemiBold,
    Nunito_700Bold,
    Nunito_800ExtraBold,
  })
  usePushNotifications(session && hasOnboarded ? user?.id : undefined)

  useEffect(() => {
    unsubRef.current = initialize()
    return () => unsubRef.current?.()
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!isLoading) SplashScreen.hideAsync()
  }, [isLoading])

  // Resume a WhatsApp invite after the user finished signing in / onboarding.
  useEffect(() => {
    if (session && hasOnboarded && pendingInviteToken) {
      const token = pendingInviteToken
      setPendingInviteToken(null)
      // '/invite' is a new route; the typed-routes map regenerates on the
      // next dev-server start, so cast here until then.
      router.replace({
        pathname: '/invite',
        params: { token },
      } as unknown as Parameters<typeof router.replace>[0])
    }
  }, [session, hasOnboarded, pendingInviteToken, setPendingInviteToken, router])

  // Hold render until auth state is resolved — prevents
  // Stack.Protected from flashing the wrong screen on boot
  if (isLoading || !fontsLoaded) return <View style={{ flex: 1, backgroundColor: '#F3F4F5' }} />

  return (
    <ErrorBoundary>
      <GestureHandlerRootView style={{ flex: 1 }}>
        <SafeAreaProvider>
          {!splashDone && <AnimatedSplash onFinish={() => setSplashDone(true)} />}
          <Stack screenOptions={{ headerShown: false }}>
            {/* Authenticated + onboarded → home */}
            <Stack.Protected guard={!!session && hasOnboarded}>
              <Stack.Screen name="(tabs)" />
              <Stack.Screen name="notifications" />
              <Stack.Screen name="dashboard" />
              <Stack.Screen name="account-settings" />
            </Stack.Protected>

            {/* Authenticated + not onboarded → setup profile */}
            <Stack.Protected guard={!!session && !hasOnboarded}>
              <Stack.Screen name="onboarding" />
            </Stack.Protected>

            {/* Not authenticated → auth screens */}
            <Stack.Protected guard={!session}>
              <Stack.Screen name="(auth)" />
            </Stack.Protected>
          </Stack>
          <Toast />
        </SafeAreaProvider>
      </GestureHandlerRootView>
    </ErrorBoundary>
  )
}
