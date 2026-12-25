import { useEffect } from "react"
import { useNavigation, type ParamListBase } from "@react-navigation/native"
import type { NativeStackNavigationProp } from "@react-navigation/native-stack"
import { useWorkoutApi } from "@lift/engine-client/react"
import { useDayRollover } from "./activeDate"
import { holdWhileCovered, newestSetAt } from "./dayRollover"

/**
 * Connects the day rollover to the signed-in app: the engine it asks for the
 * last logged set, and the stack screens (set logger, picker) that hold the
 * day while they cover the tabs. Renders nothing. A component of its own so
 * the tab navigator does not re-render with it.
 */
export function DayRolloverBinding() {
  const rollover = useDayRollover()
  const api = useWorkoutApi()
  const navigation = useNavigation<NativeStackNavigationProp<ParamListBase>>()
  useEffect(() => holdWhileCovered(rollover, navigation), [rollover, navigation])
  useEffect(() => {
    rollover.setReader(async (date) => newestSetAt(await api.getWorkoutByDate(date)))
    // Covers a phone left on the sign-in screen overnight.
    void rollover.returned()
    return () => rollover.setReader(null)
  }, [rollover, api])
  return null
}
