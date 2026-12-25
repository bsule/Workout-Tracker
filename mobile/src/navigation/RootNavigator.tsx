import { useEffect } from "react"
import { Pressable, StyleSheet, View } from "react-native"
import { Ionicons } from "@expo/vector-icons"
import {
  createNavigationContainerRef,
  NavigationContainer,
  DefaultTheme,
  type ParamListBase,
  useNavigation,
} from "@react-navigation/native"
import { createNativeStackNavigator, type NativeStackNavigationProp } from "@react-navigation/native-stack"
import { createBottomTabNavigator } from "@react-navigation/bottom-tabs"
import { useAuth } from "../auth/AuthProvider"
import { isLight, theme } from "../theme/theme"
import { LoginScreen } from "../screens/LoginScreen"
import { SignupScreen } from "../screens/SignupScreen"
import { DayScreen } from "../screens/DayScreen"
import { CalendarScreen } from "../screens/CalendarScreen"
import { EditExerciseScreen } from "../screens/EditExerciseScreen"
import { ExerciseDetailScreen } from "../screens/ExerciseDetailScreen"
import { ExercisePickerScreen } from "../screens/ExercisePickerScreen"
import { ExercisesScreen } from "../screens/ExercisesScreen"
import { OneRepMaxScreen } from "../screens/OneRepMaxScreen"
import { SettingsScreen } from "../screens/SettingsScreen"
import { NewExerciseScreen } from "../screens/NewExerciseScreen"
import { SetLoggerScreen } from "../screens/SetLoggerScreen"
import { CategoryStylesScreen } from "../screens/CategoryStylesScreen"
import { GymsScreen } from "../screens/GymsScreen"
import { ImportExportScreen } from "../screens/ImportExportScreen"
import { BackupRestoreScreen } from "../screens/BackupRestoreScreen"
import { GeneralSettingsScreen } from "../screens/settings/GeneralSettingsScreen"
import { SetLoggerSettingsScreen } from "../screens/settings/SetLoggerSettingsScreen"
import { RestTimerSettingsScreen } from "../screens/settings/RestTimerSettingsScreen"
// import { AiPlanScreen } from "../screens/AiPlanScreen" // AI disabled for now
import { DayRolloverBinding } from "../state/DayRolloverBinding"
import { TabFadeIn } from "../components/TabFadeIn"
import { pickerOpeningGuard } from "./workoutPickerGuard"
import { bindPickerPreload } from "./pickerLifecycle"

const Stack = createNativeStackNavigator()
const Tabs = createBottomTabNavigator()

const navTheme = {
  ...DefaultTheme,
  dark: !isLight(),
  colors: {
    ...DefaultTheme.colors,
    background: theme.colors.background,
    card: theme.colors.card,
    text: theme.colors.foreground,
    border: theme.colors.border,
    primary: theme.colors.primary,
    notification: theme.colors.destructive,
  },
}

const screenOptions = {
  headerStyle: { backgroundColor: theme.colors.background },
  headerTintColor: theme.colors.foreground,
  headerShadowVisible: false,
  contentStyle: { backgroundColor: theme.colors.background },
  sceneStyle: { backgroundColor: theme.colors.background },
  cardStyle: { backgroundColor: theme.colors.background },
}

// Native-stack-only options. Forces the iOS back button to show only a
// chevron, not the previous screen's title.
// animationDuration shortens the iOS push from the ~350ms default so taps on
// home-tab rows (Settings → General/SetLogger/RestTimer settings, CategoryStyles/Gyms/ImportExport/BackupRestore, Exercises →
// ExerciseDetail/EditExercise, etc.) feel near-instant.
const stackScreenOptions = {
  ...screenOptions,
  headerBackButtonDisplayMode: "minimal" as const,
  headerBackTitle: "",
  headerBackTitleVisible: false,
  animationDuration: 180,
}

const navigationRef = createNavigationContainerRef<ParamListBase>()

// Stub component used as the route target for the center "+" tab. The tab's
// custom button intercepts the press and opens the picker sheet instead of
// rendering this screen, but bottom-tab navigator still requires a component.
function NoopScreen() {
  return null
}

// Wrap each real tab screen in TabFadeIn so its content fades in on focus.
// Defined at module scope (not inline inside MainTabs) so React doesn't
// remount the wrapper on every MainTabs re-render.
function TodayTab(props: any) {
  return (
    <TabFadeIn>
      <DayScreen {...props} />
    </TabFadeIn>
  )
}
function ExercisesTab(props: any) {
  return (
    <TabFadeIn>
      <ExercisesScreen {...props} />
    </TabFadeIn>
  )
}
function CalendarTab(props: any) {
  return (
    <TabFadeIn>
      <CalendarScreen {...props} />
    </TabFadeIn>
  )
}
function SettingsTab(props: any) {
  return (
    <TabFadeIn>
      <SettingsScreen {...props} />
    </TabFadeIn>
  )
}

function TabIcon({
  name,
  color,
  focused,
}: {
  name: keyof typeof Ionicons.glyphMap
  color: string
  focused: boolean
}) {
  return (
    <View style={styles.tabIcon}>
      <Ionicons
        name={name}
        size={22}
        color={focused ? theme.colors.foreground : color}
        style={focused && styles.tabIconFocused}
      />
    </View>
  )
}

function MainTabs() {
  const navigation = useNavigation<NativeStackNavigationProp<ParamListBase>>()
  useEffect(() => bindPickerPreload(navigation, {
    request: (callback) => requestIdleCallback(callback),
    cancel: cancelIdleCallback,
  }), [navigation])
  return (
    <>
      <DayRolloverBinding />
      <Tabs.Navigator
        // Pre-mount every tab. Lazy mount on first focus is the cause of the
        // "header pops in late / content shifts" jank — the screen first
        // renders before its container has been measured, then re-renders.
        // Eager mount is cheap here (no big screens) and gives a smooth
        // first focus.
        screenOptions={{
          ...screenOptions,
          headerShown: false,
          lazy: false,
          // The built-in `animation: "fade"` was tried here to soften the bare
          // cut on tab switches, but interrupted transitions (rapid retaps)
          // leave the destination's opacity Animated.Value stuck near the
          // unfocused end, painting a black tab until the user bounces off
          // and back. The fade now lives inside each tab via TabFadeIn,
          // driven by Reanimated, which cancels in-flight ramps cleanly.
          sceneStyle: { backgroundColor: theme.colors.background },
          tabBarStyle: {
            backgroundColor: theme.colors.background,
            borderTopColor: theme.colors.border,
            borderTopWidth: StyleSheet.hairlineWidth,
            height: 70,
            paddingTop: 8,
            paddingBottom: 10,
          },
          tabBarShowLabel: false,
          tabBarActiveTintColor: theme.colors.foreground,
          tabBarInactiveTintColor: theme.colors.muted,
        }}
      >
        <Tabs.Screen
          name="Today"
          component={TodayTab}
          options={{
            tabBarIcon: ({ color, focused }) => (
              <TabIcon name="today-outline" color={color} focused={focused} />
            ),
          }}
        />
        <Tabs.Screen
          name="Exercises"
          component={ExercisesTab}
          options={{
            tabBarIcon: ({ color, focused }) => (
              <TabIcon name="barbell-outline" color={color} focused={focused} />
            ),
          }}
        />
        <Tabs.Screen
          name="Add"
          component={NoopScreen}
          options={{
            tabBarIcon: () => <Ionicons name="add" size={26} color={theme.colors.muted} />,
            tabBarButton: (props: any) => (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Add workout"
                onPress={() => {
                  if (!navigationRef.isReady()) return
                  const state = navigationRef.getRootState()
                  if (!state || state.routes[state.index]?.name !== "Main") return
                  pickerOpeningGuard.open(() => navigationRef.navigate("ExercisePicker"))
                }}
                unstable_pressDelay={0}
                style={[props.style, styles.fabBtn]}
              >
                {props.children}
              </Pressable>
            ),
          }}
        />
        <Tabs.Screen
          name="Calendar"
          component={CalendarTab}
          options={{
            tabBarIcon: ({ color, focused }) => (
              <TabIcon name="calendar-outline" color={color} focused={focused} />
            ),
          }}
        />
        <Tabs.Screen
          name="Settings"
          component={SettingsTab}
          options={{
            tabBarIcon: ({ color, focused }) => (
              <TabIcon name="settings-outline" color={color} focused={focused} />
            ),
          }}
        />
      </Tabs.Navigator>
    </>
  )
}

export function RootNavigator() {
  const { user } = useAuth()
  return (
    <NavigationContainer
      theme={navTheme}
      ref={navigationRef}
      onReady={() => pickerOpeningGuard.reset()}
      onStateChange={() => {
        if (navigationRef.getCurrentRoute()?.name !== "ExercisePicker") pickerOpeningGuard.reset()
      }}
    >
      <Stack.Navigator screenOptions={stackScreenOptions}>
        {user ? (
          <>
            <Stack.Screen
              name="Main"
              component={MainTabs}
              // Useful for deeper covered routes, but native-stack keeps the
              // immediately previous screen unfrozen on Fabric. Screen data
              // uses useScreenSnapshot to stop hidden store-driven renders.
              options={{ headerShown: false, freezeOnBlur: true }}
            />
            <Stack.Screen
              name="ExerciseDetail"
              component={ExerciseDetailScreen}
              options={{ title: "" }}
            />
            {/* Stack-pushed Calendar instance used by the calendar-outline
              * button on ExerciseDetail's history. Pushing on the stack keeps
              * MainTabs frozen — without this, popping ExerciseDetail to switch
              * to the Calendar tab unfreezes every pre-mounted tab on the same
              * JS frame as the pop animation, which the user perceives as a
              * slow open. Reuses the existing CalendarScreen component. */}
            <Stack.Screen
              name="CalendarDate"
              component={CalendarScreen}
              // Slightly snappier than the global 180ms — the calendar
              // renders fully before the slide finishes, so a shorter
              // animation just gets the user to the content faster.
              // Native header, so this pushed instance gets the same back
              // button as every other pushed screen. The Calendar *tab* is a
              // different route inside MainTabs and keeps its own headerless
              // options, so it is untouched.
              options={{ title: "", animationDuration: 120 }}
            />
            <Stack.Screen
              name="EditExercise"
              component={EditExerciseScreen}
              options={{ headerShown: false, presentation: "modal" }}
            />
            <Stack.Screen
              name="ExercisePicker"
              component={ExercisePickerScreen}
              options={{ headerShown: false }}
            />
            <Stack.Screen
              name="OneRepMax"
              component={OneRepMaxScreen}
              options={{ headerShown: false, presentation: "modal" }}
            />
            <Stack.Screen
              name="NewExercise"
              component={NewExerciseScreen}
              options={{ headerShown: false }}
            />
            <Stack.Screen
              name="GeneralSettings"
              component={GeneralSettingsScreen}
              options={{ title: "General" }}
            />
            <Stack.Screen
              name="SetLoggerSettings"
              component={SetLoggerSettingsScreen}
              options={{ title: "Set logger" }}
            />
            <Stack.Screen
              name="RestTimerSettings"
              component={RestTimerSettingsScreen}
              options={{ title: "Rest timer" }}
            />
            <Stack.Screen
              name="CategoryStyles"
              component={CategoryStylesScreen}
              options={{ title: "Categories" }}
            />
            <Stack.Screen
              name="Gyms"
              component={GymsScreen}
              options={{ title: "Gyms" }}
            />
            <Stack.Screen
              name="ImportExport"
              component={ImportExportScreen}
              options={{ title: "Import / Export" }}
            />
            <Stack.Screen
              name="BackupRestore"
              component={BackupRestoreScreen}
              options={{ title: "Backup & Restore" }}
            />
            {/* AI plan screen disabled for now.
            <Stack.Screen
              name="AiPlan"
              component={AiPlanScreen}
              options={{ headerShown: false, presentation: "modal" }}
            />
            */}
            <Stack.Screen
              name="SetLogger"
              component={SetLoggerScreen}
              // Native header, same as ExerciseDetail and the Settings
              // sub-pages. This screen used to hide it and draw its own back
              // chevron, to avoid the circular press-state highlight iOS puts
              // on nav-bar buttons. On iOS 26 that highlight is the liquid
              // glass back button, so the reason to avoid it is gone and the
              // custom chevron was the odd one out.
              options={({ route }) => ({
                title: "",
                // Disable before the first native frame; the logger restores
                // swipe-back once opening and picker removal have finished.
                gestureEnabled: !(route.params as { pickerRouteKey?: string } | undefined)?.pickerRouteKey,
              })}
            />
          </>
        ) : (
          <>
            <Stack.Screen name="Login" component={LoginScreen} options={{ headerShown: false }} />
            <Stack.Screen name="Signup" component={SignupScreen} options={{ headerShown: false }} />
          </>
        )}
      </Stack.Navigator>
    </NavigationContainer>
  )
}

const styles = StyleSheet.create({
  tabIcon: {
    width: 32,
    height: 32,
    alignItems: "center",
    justifyContent: "center",
  },
  tabIconFocused: {
    // A white glow on dark. A dark glow on the light palette reads as a blur.
    textShadowColor: isLight() ? "transparent" : "rgba(255,255,255,0.55)",
    textShadowRadius: 8,
  },
  // Empty style — kept so we can spread the default tab button style and
  // optionally override later.
  fabBtn: {},
})
