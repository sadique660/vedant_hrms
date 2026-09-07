import React from 'react';
import { View, Pressable, StyleSheet } from 'react-native';
import { Text } from '@/components/ui/text';
import { Tabs } from 'expo-router/js-tabs';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Haptics from 'expo-haptics';

import { colors, radius, shadow, fonts } from '@/lib/theme';

/**
 * Described structurally rather than imported from @react-navigation/bottom-tabs.
 *
 * expo-router ships its own copy of the navigation types, and importing the
 * package's version puts two incompatible type trees in the same file. Only
 * these four members are used, so naming them directly is both accurate and
 * immune to that clash.
 */
type TabBarProps = {
  state: { index: number; routes: { key: string; name: string }[] };
  navigation: {
    emit: (event: {
      type: 'tabPress';
      target: string;
      canPreventDefault: true;
    }) => { defaultPrevented: boolean };
    navigate: (name: string) => void;
  };
};

const TAB_META: Record<string, { label: string; icon: keyof typeof Ionicons.glyphMap }> = {
  index: { label: 'Home', icon: 'home' },
  menu: { label: 'Menu', icon: 'grid' },
};

/**
 * The bar from the reference design: two flat destinations with a raised
 * check-in button floating between them.
 *
 * Check-in is a modal route rather than a tab, because it is an action with an
 * outcome, not a place. Making it a tab would let someone swipe back into a
 * half-finished punch with the camera still warm.
 */
function TabBar({ state, navigation }: TabBarProps) {
  const insets = useSafeAreaInsets();
  const router = useRouter();

  return (
    <View style={[styles.bar, { paddingBottom: Math.max(insets.bottom, 10) }]}>
      {state.routes.map((route, index) => {
        const meta = TAB_META[route.name];
        if (!meta) return null;

        const focused = state.index === index;

        const onPress = () => {
          const event = navigation.emit({ type: 'tabPress', target: route.key, canPreventDefault: true });
          if (!focused && !event.defaultPrevented) navigation.navigate(route.name);
        };

        const tab = (
          <Pressable key={route.key} onPress={onPress} style={styles.tab} hitSlop={6}>
            <Ionicons
              name={
                focused
                  ? meta.icon
                  : (`${String(meta.icon)}-outline` as keyof typeof Ionicons.glyphMap)
              }
              size={23}
              color={focused ? colors.brandStrong : colors.inkMuted}
            />
            <Text style={[styles.tabLabel, focused && styles.tabLabelActive]}>{meta.label}</Text>
          </Pressable>
        );

        // Drop the raised action button between the two destinations.
        if (index === 0) {
          return (
            <React.Fragment key={route.key}>
              {tab}
              <Pressable
                key="punch"
                onPress={() => {
                  void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
                  router.push('/check-in');
                }}
                style={({ pressed }) => [styles.fab, pressed && { transform: [{ scale: 0.94 }] }]}>
                <Ionicons name="finger-print" size={26} color="#FFFFFF" />
              </Pressable>
            </React.Fragment>
          );
        }

        return tab;
      })}
    </View>
  );
}

export default function TabsLayout() {
  return (
    <Tabs tabBar={(props) => <TabBar {...props} />} screenOptions={{ headerShown: false }}>
      <Tabs.Screen name="index" />
      <Tabs.Screen name="menu" />
    </Tabs>
  );
}

const styles = StyleSheet.create({
  bar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-around',
    backgroundColor: colors.surface,
    borderTopWidth: 1,
    borderTopColor: colors.line,
    paddingTop: 10,
    paddingHorizontal: 12,
  },
  tab: { flex: 1, alignItems: 'center', gap: 3, paddingVertical: 2 },
  tabLabel: { fontSize: 10, fontFamily: fonts.semibold, fontWeight: '600', color: colors.inkMuted },
  tabLabelActive: { color: colors.brandStrong, fontFamily: fonts.bold, fontWeight: '700' },
  fab: {
    width: 58,
    height: 58,
    borderRadius: radius.pill,
    backgroundColor: colors.brandStrong,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: -30,
    borderWidth: 4,
    borderColor: colors.surface,
    ...shadow.raised,
  },
});
