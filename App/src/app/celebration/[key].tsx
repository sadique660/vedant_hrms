import React from 'react';
import { View, StyleSheet, Image, Pressable, ActivityIndicator, RefreshControl } from 'react-native';
import { Text, TextInput } from '@/components/ui/text';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import dayjs from 'dayjs';

import { getCelebration, getGreetings, addWish } from '@/services';
import { getErrorMessage, resolveMediaUrl } from '@/lib/api';
import { colors, radius, spacing, fonts } from '@/lib/theme';
import { getInitials } from '@/lib/format';
import { Button, EmptyState } from '@/components/ui';
import { ScreenHeader } from '@/components/screen-header';
import { KeyboardAwareScrollView } from '@/components/keyboard-aware-scroll';

/** Birthdays pink, anniversaries amber, company celebrations brand blue. */
function toneFor(kind?: string) {
  if (kind === 'BIRTHDAY') return { fg: colors.rose, tint: colors.roseTint, icon: 'gift' as const };
  if (kind === 'COMPANY') {
    return { fg: colors.brandStrong, tint: colors.brandTint, icon: 'sparkles' as const };
  }
  return { fg: colors.warningInk, tint: colors.warningTint, icon: 'ribbon' as const };
}

export default function CelebrationScreen() {
  const router = useRouter();
  const { key } = useLocalSearchParams<{ key: string }>();
  const queryClient = useQueryClient();

  const [message, setMessage] = React.useState('');
  const [emoji, setEmoji] = React.useState<string | null>(null);
  const [error, setError] = React.useState<string | null>(null);

  const query = useQuery({
    queryKey: ['celebration', key],
    queryFn: () => getCelebration(String(key)),
    enabled: Boolean(key),
  });

  const greetings = useQuery({
    queryKey: ['greetings'],
    queryFn: getGreetings,
    staleTime: 24 * 60 * 60_000,
  });

  const send = useMutation({
    mutationFn: () =>
      addWish(String(key), {
        message: message.trim() || undefined,
        emoji: emoji ?? undefined,
      }),
    onSuccess: () => {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      setMessage('');
      setEmoji(null);
      setError(null);
      void queryClient.invalidateQueries({ queryKey: ['celebration', key] });
      void queryClient.invalidateQueries({ queryKey: ['celebrations'] });
      void queryClient.invalidateQueries({ queryKey: ['dashboard'] });
    },
    onError: (e) => setError(getErrorMessage(e)),
  });

  if (query.isLoading) {
    return (
      <View style={styles.center}>
        <ActivityIndicator color={colors.brandStrong} />
      </View>
    );
  }

  if (query.isError || !query.data) {
    return (
      <View style={styles.flex}>
        <ScreenHeader title="Celebration" />
        <EmptyState
          title="Celebration not found"
          message="It may have been removed."
          icon={<Ionicons name="sad-outline" size={24} color={colors.inkMuted} />}
        />
      </View>
    );
  }

  const item = query.data;
  const tone = toneFor(item.kind);
  const photo = resolveMediaUrl(item.photoUrl ?? null);
  const wishes = item.wishes ?? [];
  const canSend = (message.trim().length > 0 || Boolean(emoji)) && !send.isPending;

  return (
    <View style={styles.flex}>
      <ScreenHeader title="Celebration" />

      <KeyboardAwareScrollView
        contentContainerStyle={styles.body}
        refreshControl={
          <RefreshControl
            refreshing={query.isRefetching}
            onRefresh={() => query.refetch()}
            tintColor={colors.brandStrong}
          />
        }>
        {/* --- Who or what is being celebrated --- */}
        <View style={[styles.hero, { backgroundColor: tone.tint }]}>
          <View style={[styles.avatar, { backgroundColor: tone.fg }]}>
            {photo ? (
              <Image source={{ uri: photo }} style={styles.avatarImage} />
            ) : item.kind === 'COMPANY' ? (
              <Text style={styles.avatarEmoji}>{item.emoji || '🎉'}</Text>
            ) : (
              <Text style={styles.avatarText}>{getInitials(item.fullName ?? item.title)}</Text>
            )}
          </View>

          <Text style={[styles.heroTitle, { color: tone.fg }]}>{item.title}</Text>
          <Text style={styles.heroDate}>
            {dayjs(item.date).format('dddd, D MMMM YYYY')}
            {item.daysAway === 0 ? ' · today' : ''}
          </Text>
          {item.description ? <Text style={styles.heroBody}>{item.description}</Text> : null}
        </View>

        {/* --- Write one --- */}
        {item.canWish && !item.wishedByMe ? (
          <View style={styles.composer}>
            <Text style={styles.composerTitle}>Send your wishes</Text>

            <View style={styles.emojiWrap}>
              {(greetings.data ?? []).map((option) => {
                const active = option === emoji;
                return (
                  <Pressable
                    key={option}
                    onPress={() => setEmoji(active ? null : option)}
                    style={[
                      styles.emojiChip,
                      active && { borderColor: tone.fg, backgroundColor: tone.tint },
                    ]}>
                    <Text style={styles.emojiText}>{option}</Text>
                  </Pressable>
                );
              })}
            </View>

            <TextInput
              value={message}
              onChangeText={setMessage}
              placeholder={
                item.kind === 'BIRTHDAY'
                  ? 'Happy birthday! Have a wonderful day.'
                  : item.kind === 'WORK_ANNIVERSARY'
                    ? 'Congratulations on the milestone!'
                    : 'Write something for everyone.'
              }
              placeholderTextColor={colors.inkMuted}
              multiline
              maxLength={500}
              style={styles.input}
            />
            <Text style={styles.counter}>{message.length}/500</Text>

            {error ? (
              <View style={styles.errorBox}>
                <Ionicons name="alert-circle" size={15} color={colors.criticalInk} />
                <Text style={styles.errorText}>{error}</Text>
              </View>
            ) : null}

            <Button
              label="Send wishes"
              onPress={() => send.mutate()}
              loading={send.isPending}
              disabled={!canSend}
              full
            />
          </View>
        ) : (
          <View style={styles.closed}>
            <Ionicons
              name={item.wishedByMe ? 'checkmark-circle' : 'time-outline'}
              size={16}
              color={item.wishedByMe ? colors.good : colors.inkMuted}
            />
            <Text style={styles.closedText}>
              {item.wishedByMe
                ? 'You have already sent your wishes.'
                : /*
                     Says why rather than hiding the box: a composer that simply
                     is not there reads as something broken.
                   */
                  'Wishes could only be sent on the day. You can still read them below.'}
            </Text>
          </View>
        )}

        {/* --- Everyone who wished --- */}
        <View style={styles.threadHead}>
          <Text style={styles.threadTitle}>
            {wishes.length === 0
              ? 'Wishes'
              : `${wishes.length} ${wishes.length === 1 ? 'wish' : 'wishes'}`}
          </Text>
        </View>

        {wishes.length === 0 ? (
          <View style={styles.emptyThread}>
            <Text style={styles.emptyThreadText}>
              {item.canWish
                ? 'Nobody has wished yet. Be the first.'
                : 'No wishes were sent on the day.'}
            </Text>
          </View>
        ) : (
          wishes.map((wish) => {
            const senderPhoto = resolveMediaUrl(wish.sender.photoUrl);
            return (
              <View key={wish.id} style={styles.wishCard}>
                <View style={styles.wishAvatar}>
                  {senderPhoto ? (
                    <Image source={{ uri: senderPhoto }} style={styles.avatarImage} />
                  ) : (
                    <Text style={styles.wishInitials}>{getInitials(wish.sender.fullName)}</Text>
                  )}
                </View>

                <View style={{ flex: 1 }}>
                  <View style={styles.wishTop}>
                    <Text style={styles.wishName} numberOfLines={1}>
                      {wish.sender.fullName}
                    </Text>
                    {wish.emoji ? <Text style={styles.wishEmoji}>{wish.emoji}</Text> : null}
                  </View>
                  {wish.message ? <Text style={styles.wishMessage}>{wish.message}</Text> : null}
                  <Text style={styles.wishWhen}>{dayjs(wish.createdAt).format('D MMM, h:mm A')}</Text>
                </View>
              </View>
            );
          })
        )}

        <View style={{ height: 24 }} />
      </KeyboardAwareScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, backgroundColor: colors.plane },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.plane },
  body: { padding: spacing.lg, gap: spacing.md },

  hero: { borderRadius: radius.lg, padding: spacing.lg, alignItems: 'center', gap: 6 },
  avatar: {
    width: 64,
    height: 64,
    borderRadius: 32,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
    marginBottom: 4,
  },
  avatarImage: { width: '100%', height: '100%' },
  avatarText: { fontFamily: fonts.extrabold, fontWeight: '800', fontSize: 22, color: '#FFFFFF' },
  avatarEmoji: { fontSize: 30 },
  heroTitle: {
    fontFamily: fonts.extrabold,
    fontWeight: '800',
    fontSize: 18,
    textAlign: 'center',
  },
  heroDate: { fontFamily: fonts.semibold, fontWeight: '600', fontSize: 12, color: colors.ink2 },
  heroBody: {
    fontFamily: fonts.regular,
    fontSize: 12.5,
    lineHeight: 19,
    color: colors.ink2,
    textAlign: 'center',
    marginTop: 2,
  },

  composer: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.line,
    padding: spacing.md,
    gap: spacing.sm,
  },
  composerTitle: { fontFamily: fonts.bold, fontWeight: '700', fontSize: 14, color: colors.ink },

  emojiWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  emojiChip: {
    width: 42,
    height: 42,
    borderRadius: radius.md,
    borderWidth: 1.5,
    borderColor: colors.line,
    backgroundColor: colors.surface2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emojiText: { fontSize: 20 },

  input: {
    minHeight: 92,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.surface2,
    padding: spacing.md,
    fontFamily: fonts.regular,
    fontSize: 13.5,
    lineHeight: 20,
    color: colors.ink,
    textAlignVertical: 'top',
  },
  counter: { alignSelf: 'flex-end', fontSize: 10.5, color: colors.inkMuted, fontFamily: fonts.regular },

  errorBox: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 6,
    backgroundColor: colors.criticalTint,
    borderRadius: radius.sm,
    padding: 10,
  },
  errorText: {
    flex: 1,
    fontFamily: fonts.semibold,
    fontWeight: '600',
    fontSize: 12,
    lineHeight: 17,
    color: colors.criticalInk,
  },

  closed: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    backgroundColor: colors.surface2,
    borderRadius: radius.md,
    padding: spacing.md,
  },
  closedText: {
    flex: 1,
    fontFamily: fonts.regular,
    fontSize: 12.5,
    lineHeight: 18,
    color: colors.ink2,
  },

  threadHead: { marginTop: spacing.sm },
  threadTitle: { fontFamily: fonts.bold, fontWeight: '700', fontSize: 14, color: colors.ink },

  emptyThread: {
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.line,
    padding: spacing.lg,
    alignItems: 'center',
  },
  emptyThreadText: { fontFamily: fonts.regular, fontSize: 12.5, color: colors.inkMuted },

  wishCard: {
    flexDirection: 'row',
    gap: spacing.sm,
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.line,
    padding: spacing.md,
  },
  wishAvatar: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: colors.surface3,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  wishInitials: { fontFamily: fonts.bold, fontWeight: '700', fontSize: 12, color: colors.ink2 },
  wishTop: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  wishName: { fontFamily: fonts.bold, fontWeight: '700', fontSize: 13, color: colors.ink, flexShrink: 1 },
  wishEmoji: { fontSize: 16 },
  wishMessage: {
    fontFamily: fonts.regular,
    fontSize: 13,
    lineHeight: 19,
    color: colors.ink2,
    marginTop: 2,
  },
  wishWhen: { fontFamily: fonts.regular, fontSize: 10.5, color: colors.inkMuted, marginTop: 4 },
});
